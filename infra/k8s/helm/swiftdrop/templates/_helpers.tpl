{{/*
Labels. Call with (dict "root" $ "name" "<object name>" "component" "<component>").
*/}}
{{- define "swiftdrop.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{ include "swiftdrop.podLabels" . }}
{{- end }}

{{/* Labels of a pod template: the selector labels plus component and part-of. */}}
{{- define "swiftdrop.podLabels" -}}
{{ include "swiftdrop.selectorLabels" . }}
app.kubernetes.io/component: {{ .component }}
app.kubernetes.io/part-of: swiftdrop
{{- end }}

{{- define "swiftdrop.selectorLabels" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end }}

{{/* Name of the Secret every workload reads. */}}
{{- define "swiftdrop.secretName" -}}
{{- .Values.secrets.existingSecret | default "swiftdrop-secrets" -}}
{{- end }}

{{/* Image of one of the SwiftDrop services or frontends. Call with (dict "root" $ "name" "<service>" "image" <override or "">). */}}
{{- define "swiftdrop.appImage" -}}
{{- if .image -}}
{{- .image -}}
{{- else -}}
{{- $g := .root.Values.global -}}
{{- printf "%s%s%s:%s" $g.imageRegistry $g.imagePrefix .name $g.imageTag -}}
{{- end -}}
{{- end }}

{{/* Container securityContext shared by every container. */}}
{{- define "swiftdrop.containerSecurityContext" -}}
allowPrivilegeEscalation: false
capabilities:
  drop: ["ALL"]
{{- end }}

{{/* Small resources of the init and hook containers. */}}
{{- define "swiftdrop.smallResources" -}}
requests:
  cpu: 10m
  memory: 16Mi
limits:
  cpu: 100m
  memory: 64Mi
{{- end }}

{{/* One env entry read from the Secret. Call with (dict "root" $ "env" "<VARIABLE>" "key" "<secret key>"). */}}
{{- define "swiftdrop.secretEnv" -}}
- name: {{ .env }}
  valueFrom:
    secretKeyRef:
      name: {{ include "swiftdrop.secretName" .root }}
      key: {{ .key }}
      {{- if has .key .root.Values.secrets.optional }}
      optional: true
      {{- end }}
{{- end }}

{{/*
Init container that waits for a dependency. Call with (dict "root" $ "target" "postgres|rabbitmq|redis").
*/}}
{{- define "swiftdrop.waitFor" -}}
{{- $v := .root.Values -}}
{{- if eq .target "postgres" }}
- name: wait-for-postgres
  image: {{ $v.global.waitImage }}
  imagePullPolicy: {{ $v.global.imagePullPolicy }}
  command: ["sh", "-c", "until pg_isready -q -h {{ $v.postgresql.host }} -p 5432 -t 2; do echo waiting for postgres; sleep 2; done"]
{{- else }}
{{- $host := ternary $v.rabbitmq.host $v.redis.host (eq .target "rabbitmq") }}
{{- $port := ternary 5672 6379 (eq .target "rabbitmq") }}
- name: wait-for-{{ .target }}
  image: {{ $v.global.waitImage }}
  imagePullPolicy: {{ $v.global.imagePullPolicy }}
  command: ["bash", "-c", "until timeout 2 bash -c '</dev/tcp/{{ $host }}/{{ $port }}' 2>/dev/null; do echo waiting for {{ .target }}; sleep 2; done"]
{{- end }}
  resources:
    {{- include "swiftdrop.smallResources" . | nindent 4 }}
  securityContext:
    {{- include "swiftdrop.containerSecurityContext" . | nindent 4 }}
{{- end }}

{{/* Fully qualified name of a Service in this release's namespace (nginx's resolver ignores search domains). */}}
{{- define "swiftdrop.fqdn" -}}
{{- printf "%s.%s.svc.%s" .name .root.Release.Namespace .root.Values.global.clusterDomain -}}
{{- end }}
