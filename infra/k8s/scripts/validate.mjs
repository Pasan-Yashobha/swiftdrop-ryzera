#!/usr/bin/env node
// Offline checks for the SwiftDrop Kubernetes manifests. Never contacts a cluster.
//
//   node infra/k8s/scripts/validate.mjs                 renders overlays/local and overlays/local-monitoring with
//                                                       `kubectl kustomize` (KUBECONFIG points at a missing file)
//   node infra/k8s/scripts/validate.mjs rendered.yaml   checks a saved render
//   helm template ... | node infra/k8s/scripts/validate.mjs -
//
// Prints one line per problem and exits 1 when there is any. Needs Node 18+ and js-yaml from frontend/node_modules.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const K8S = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(K8S, '..', '..');
const yaml = createRequire(join(ROOT, 'frontend', 'package.json'))('js-yaml');

// Copies that kustomize and Helm need inside their own roots, and the original each must equal. A copy may carry one
// extra comment line naming its original (JSON cannot, so definitions.json is a byte-for-byte copy).
const COPIES = [
  ['infra/postgres/init/01-init-databases.sh', 'base/files/postgres/01-init-databases.sh'],
  ['infra/postgres/init/01-init-databases.sh', 'helm/swiftdrop/files/postgres/01-init-databases.sh'],
  ['infra/rabbitmq/enabled_plugins', 'base/files/rabbitmq/enabled_plugins'],
  ['infra/rabbitmq/enabled_plugins', 'helm/swiftdrop/files/rabbitmq/enabled_plugins'],
  ['infra/rabbitmq/definitions.json', 'base/files/rabbitmq/definitions.json'],
  ['infra/rabbitmq/definitions.json', 'helm/swiftdrop/files/rabbitmq/definitions.json'],
  ['infra/prometheus/prometheus.yml', 'components/monitoring/files/prometheus/prometheus.yml'],
  ['infra/prometheus/prometheus.yml', 'helm/swiftdrop/files/prometheus/prometheus.yml'],
  ['infra/grafana/provisioning/datasources/prometheus.yml', 'components/monitoring/files/grafana/datasource-prometheus.yml'],
  ['infra/grafana/provisioning/datasources/prometheus.yml', 'helm/swiftdrop/files/grafana/datasource-prometheus.yml'],
];
// Files that only exist for Kubernetes but must stay the same in kustomize and Helm.
const TWINS = [['base/files/rabbitmq/90-kubernetes.conf', 'helm/swiftdrop/files/rabbitmq/90-kubernetes.conf']];

// docker-compose services that have no workload of their own in a render, and why.
const OPTIONAL = {
  prometheus: 'optional monitoring component (overlays/local-monitoring, Helm monitoring.enabled)',
  grafana: 'optional monitoring component (overlays/local-monitoring, Helm monitoring.enabled)',
};

const WORKLOADS = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'Job']);
const problems = [];
const report = (where, message) => problems.push(`${where}: ${message}`);

function render(dir) {
  const env = { ...process.env, KUBECONFIG: join(K8S, 'scripts', 'no-such-kubeconfig.yaml') };
  const result = spawnSync('kubectl', ['kustomize', join(K8S, dir)], { env, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (result.error || result.status !== 0) {
    report(dir, `kubectl kustomize failed: ${(result.error?.message ?? result.stderr).trim()}`);
    return null;
  }
  return result.stdout;
}

function inputs() {
  const arg = process.argv[2];
  if (arg === '-') return [['stdin', readFileSync(0, 'utf8')]];
  if (arg) return [[arg, readFileSync(arg, 'utf8')]];
  return ['overlays/local', 'overlays/local-monitoring'].map((dir) => [dir, render(dir)]).filter(([, text]) => text !== null);
}

const ns = (o) => o.metadata?.namespace ?? '(default)';
const id = (o) => `${o.kind}/${o.metadata?.name}`;
const podSpec = (o) => (o.kind === 'CronJob' ? o.spec?.jobTemplate?.spec?.template?.spec : o.spec?.template?.spec);
const podLabels = (o) => o.spec?.template?.metadata?.labels ?? {};
const matches = (selector, labels) => Object.entries(selector).every(([k, v]) => labels[k] === v);

function checkRender(name, text) {
  let docs;
  try {
    docs = yaml.loadAll(text).filter((d) => d && typeof d === 'object');
  } catch (e) {
    report(name, `YAML does not parse: ${e.message.split('\n')[0]}`);
    return null;
  }

  const seen = new Map();
  for (const o of docs) {
    if (!o.kind || !o.metadata?.name) {
      report(name, `object without kind or metadata.name: ${JSON.stringify(o).slice(0, 80)}`);
      continue;
    }
    const key = `${ns(o)}/${o.kind}/${o.metadata.name}`;
    if (seen.has(key)) report(name, `duplicate ${o.kind} "${o.metadata.name}" in namespace ${ns(o)}`);
    seen.set(key, o);
  }
  const find = (kind, namespace, n) => seen.get(`${namespace}/${kind}/${n}`);
  const workloads = docs.filter((o) => WORKLOADS.has(o.kind));

  for (const w of workloads) {
    const where = `${name} ${id(w)}`;
    const spec = podSpec(w);
    if (!spec) {
      report(where, 'no pod template');
      continue;
    }
    if (w.kind !== 'Job') {
      const selector = w.spec?.selector?.matchLabels;
      if (!selector || !Object.keys(selector).length) report(where, 'no selector.matchLabels');
      else if (!matches(selector, podLabels(w))) report(where, 'selector does not match the pod template labels');
    }
    const podSec = spec.securityContext ?? {};
    const volumes = new Map((spec.volumes ?? []).map((v) => [v.name, v]));
    const claimTemplates = new Set((w.spec?.volumeClaimTemplates ?? []).map((t) => t.metadata?.name));

    for (const v of spec.volumes ?? []) {
      if (v.configMap) checkConfigMapKeys(where, v, find('ConfigMap', ns(w), v.configMap.name), v.configMap);
      if (v.secret && !v.secret.optional && !find('Secret', ns(w), v.secret.secretName)) {
        report(where, `volume "${v.name}" names missing Secret "${v.secret.secretName}"`);
      }
      if (v.persistentVolumeClaim && !find('PersistentVolumeClaim', ns(w), v.persistentVolumeClaim.claimName)) {
        report(where, `volume "${v.name}" names missing PersistentVolumeClaim "${v.persistentVolumeClaim.claimName}"`);
      }
    }

    const containers = [
      ...(spec.initContainers ?? []).map((c) => [c, 'init']),
      ...(spec.containers ?? []).map((c) => [c, 'main']),
    ];
    for (const [c, role] of containers) {
      const at = `${where} container "${c.name}"`;
      checkImage(at, c);
      checkResources(at, c);
      checkSecurity(at, c, podSec);
      if (role === 'main' && w.kind !== 'Job') {
        for (const probe of ['startupProbe', 'readinessProbe', 'livenessProbe']) {
          if (!c[probe]) report(at, `no ${probe}`);
          else checkProbePort(at, probe, c[probe], c);
        }
      }
      const names = new Set();
      for (const e of c.env ?? []) {
        if (names.has(e.name)) report(at, `env "${e.name}" is set twice`);
        names.add(e.name);
        const cmRef = e.valueFrom?.configMapKeyRef;
        const secRef = e.valueFrom?.secretKeyRef;
        if (cmRef) checkKeyRef(at, e.name, 'ConfigMap', find('ConfigMap', ns(w), cmRef.name), cmRef);
        if (secRef) checkKeyRef(at, e.name, 'Secret', find('Secret', ns(w), secRef.name), secRef);
      }
      for (const from of c.envFrom ?? []) {
        if (from.configMapRef && !from.configMapRef.optional && !find('ConfigMap', ns(w), from.configMapRef.name)) {
          report(at, `envFrom names missing ConfigMap "${from.configMapRef.name}"`);
        }
        if (from.secretRef && !from.secretRef.optional && !find('Secret', ns(w), from.secretRef.name)) {
          report(at, `envFrom names missing Secret "${from.secretRef.name}"`);
        }
      }
      for (const m of c.volumeMounts ?? []) {
        if (!volumes.has(m.name) && !claimTemplates.has(m.name)) report(at, `mount "${m.name}" has no volume`);
        const cm = volumes.get(m.name)?.configMap;
        if (m.subPath && cm) {
          const target = find('ConfigMap', ns(w), cm.name);
          if (target && !(m.subPath in (target.data ?? {}))) report(at, `subPath "${m.subPath}" is not a key of ConfigMap "${cm.name}"`);
        }
      }
    }
  }

  for (const svc of docs.filter((o) => o.kind === 'Service')) {
    const where = `${name} ${id(svc)}`;
    const selector = svc.spec?.selector;
    if (!selector) {
      report(where, 'no selector');
      continue;
    }
    const pods = workloads.filter((w) => ns(w) === ns(svc) && w.kind !== 'Job' && matches(selector, podLabels(w)));
    if (!pods.length) {
      report(where, 'selector matches no pod template');
      continue;
    }
    for (const p of svc.spec.ports ?? []) {
      const target = p.targetPort ?? p.port;
      const ok = pods.some((w) => (podSpec(w).containers ?? []).some((c) =>
        (c.ports ?? []).some((cp) => (typeof target === 'string' ? cp.name === target : cp.containerPort === target))));
      if (!ok) report(where, `targetPort ${target} of port "${p.name ?? p.port}" is not a container port`);
    }
  }

  for (const ing of docs.filter((o) => o.kind === 'Ingress')) {
    const where = `${name} ${id(ing)}`;
    if (!ing.spec?.ingressClassName) report(where, 'no ingressClassName');
    const backends = [];
    if (ing.spec?.defaultBackend) backends.push(ing.spec.defaultBackend);
    for (const rule of ing.spec?.rules ?? []) for (const p of rule.http?.paths ?? []) backends.push(p.backend);
    for (const b of backends) {
      const svc = find('Service', ns(ing), b.service?.name);
      if (!svc) {
        report(where, `backend names missing Service "${b.service?.name}"`);
        continue;
      }
      const port = b.service.port ?? {};
      const ok = (svc.spec.ports ?? []).some((p) => (port.name ? p.name === port.name : p.port === port.number));
      if (!ok) report(where, `backend port ${port.name ?? port.number} is not a port of Service "${svc.metadata.name}"`);
    }
  }

  return docs;

  function checkConfigMapKeys(where, volume, target, ref) {
    if (!target) {
      if (!ref.optional) report(where, `volume "${volume.name}" names missing ConfigMap "${ref.name}"`);
      return;
    }
    for (const item of ref.items ?? []) {
      if (!(item.key in (target.data ?? {}))) report(where, `volume "${volume.name}" item "${item.key}" is not in ConfigMap "${ref.name}"`);
    }
  }

  function checkKeyRef(where, envName, kind, target, ref) {
    if (ref.optional) return;
    if (!target) {
      report(where, `env "${envName}" names missing ${kind} "${ref.name}"`);
      return;
    }
    const data = { ...(target.data ?? {}), ...(target.stringData ?? {}), ...(target.binaryData ?? {}) };
    if (!(ref.key in data)) report(where, `env "${envName}" names missing key "${ref.key}" of ${kind} "${ref.name}"`);
  }
}

function checkImage(where, c) {
  const image = c.image ?? '';
  if (!image) return report(where, 'no image');
  const afterSlash = image.slice(image.lastIndexOf('/') + 1);
  const tag = afterSlash.includes('@') ? 'digest' : afterSlash.includes(':') ? afterSlash.split(':').pop() : 'latest';
  if (tag === 'latest' && c.imagePullPolicy !== 'IfNotPresent') {
    report(where, `image "${image}" uses latest without imagePullPolicy IfNotPresent`);
  }
}

function checkResources(where, c) {
  for (const part of ['requests', 'limits']) {
    for (const r of ['cpu', 'memory']) {
      if (c.resources?.[part]?.[r] === undefined) report(where, `no resources.${part}.${r}`);
    }
  }
}

function checkSecurity(where, c, podSec) {
  const sec = c.securityContext;
  if (!sec) return report(where, 'no securityContext');
  if (sec.allowPrivilegeEscalation !== false) report(where, 'allowPrivilegeEscalation is not false');
  if (!(sec.capabilities?.drop ?? []).includes('ALL')) report(where, 'capabilities do not drop ALL');
  if ((sec.runAsNonRoot ?? podSec.runAsNonRoot) !== true) report(where, 'runAsNonRoot is not true');
  if ((sec.seccompProfile?.type ?? podSec.seccompProfile?.type) !== 'RuntimeDefault') report(where, 'seccompProfile is not RuntimeDefault');
}

function checkProbePort(where, probe, p, c) {
  const port = p.httpGet?.port ?? p.tcpSocket?.port;
  if (port === undefined) return;
  const ok = (c.ports ?? []).some((cp) => (typeof port === 'string' ? cp.name === port : cp.containerPort === port));
  if (!ok) report(where, `${probe} port ${port} is not a container port`);
}

function checkCopies() {
  const normalise = (text) => text.replace(/\r\n/g, '\n');
  const marker = /^[#%] Copy of \S+, kept identical by infra\/k8s\/scripts\/validate\.mjs/;
  for (const [original, copy] of COPIES) {
    const copyPath = join(K8S, copy);
    if (!existsSync(copyPath)) {
      report('copies', `missing infra/k8s/${copy} (copy of ${original})`);
      continue;
    }
    const lines = normalise(readFileSync(copyPath, 'utf8')).split('\n');
    const stripped = lines.filter((line, i) => !(i < 2 && marker.test(line))).join('\n');
    if (stripped !== normalise(readFileSync(join(ROOT, original), 'utf8'))) {
      report('copies', `infra/k8s/${copy} differs from ${original}: copy the original again`);
    }
  }
  for (const [a, b] of TWINS) {
    if (normalise(readFileSync(join(K8S, a), 'utf8')) !== normalise(readFileSync(join(K8S, b), 'utf8'))) {
      report('copies', `infra/k8s/${b} differs from infra/k8s/${a}`);
    }
  }
}

function checkCompose(name, docs) {
  const compose = yaml.load(readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8'));
  const names = new Set(docs.filter((o) => WORKLOADS.has(o.kind)).map((o) => o.metadata.name));
  for (const service of Object.keys(compose.services ?? {})) {
    if (names.has(service)) continue;
    if (OPTIONAL[service]) continue;
    report(name, `docker-compose service "${service}" has no Deployment, StatefulSet or Job`);
  }
}

// Requests summed over one replica of every pod (init containers run before the main ones and are left out).
function totals(docs) {
  const parseCpu = (v) => (v === undefined ? 0 : String(v).endsWith('m') ? parseFloat(v) : parseFloat(v) * 1000);
  const units = { Ki: 1 / 1024, Mi: 1, Gi: 1024 };
  const parseMem = (v) => {
    if (v === undefined) return 0;
    const m = String(v).match(/^([\d.]+)(Ki|Mi|Gi)?$/);
    return m ? parseFloat(m[1]) * (m[2] ? units[m[2]] : 1 / (1024 * 1024)) : 0;
  };
  const sum = { cpu: 0, memory: 0, limitMemory: 0, pods: 0 };
  for (const w of docs.filter((o) => o.kind === 'Deployment' || o.kind === 'StatefulSet')) {
    const replicas = w.spec.replicas ?? 1;
    sum.pods += replicas;
    for (const c of podSpec(w).containers ?? []) {
      sum.cpu += replicas * parseCpu(c.resources?.requests?.cpu);
      sum.memory += replicas * parseMem(c.resources?.requests?.memory);
      sum.limitMemory += replicas * parseMem(c.resources?.limits?.memory);
    }
  }
  return sum;
}

checkCopies();
for (const [name, text] of inputs()) {
  const docs = checkRender(name, text);
  if (!docs) continue;
  checkCompose(name, docs);
  const kinds = {};
  for (const o of docs) kinds[o.kind] = (kinds[o.kind] ?? 0) + 1;
  const t = totals(docs);
  console.log(`${name}: ${docs.length} objects (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')})`);
  console.log(`${name}: ${t.pods} pods request ${Math.round(t.cpu)}m CPU and ${Math.round(t.memory)} Mi memory (limits ${Math.round(t.limitMemory)} Mi)`);
}

if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`OK (${relative(ROOT, K8S).replace(/\\/g, '/')})`);
