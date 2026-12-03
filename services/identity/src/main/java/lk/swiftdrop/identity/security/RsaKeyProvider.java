package lk.swiftdrop.identity.security;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import java.io.ByteArrayOutputStream;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.NoSuchAlgorithmException;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.RSAPublicKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import java.util.Map;
import lk.swiftdrop.identity.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * The RSA key access tokens are signed with. Configure {@code swiftdrop.security.jwt-private-key-pem}
 * ({@code JWT_PRIVATE_KEY_PEM}, PKCS#8 or PKCS#1 PEM) so the key survives restarts; the public key is derived from it
 * ({@code jwt-public-key-pem} is optional and, when given, must match). Without a private key a temporary key pair is
 * generated, which only suits development and tests: every restart then invalidates all issued tokens.
 *
 * <p>The JWK {@code kid} is the RFC 7638 thumbprint of the public key, so a different key always gets a different id
 * and the gateway (which re-reads the JWK Set when it sees an unknown {@code kid}) notices it.
 */
@Component
public class RsaKeyProvider {

    private static final Logger log = LoggerFactory.getLogger(RsaKeyProvider.class);

    private final RSAPublicKey publicKey;
    private final RSAPrivateKey privateKey;
    private final String keyId;
    private final JWKSet jwkSet;

    public RsaKeyProvider(AppProperties properties) {
        String privatePem = properties.security().jwtPrivateKeyPem();
        String publicPem = properties.security().jwtPublicKeyPem();

        if (StringUtils.hasText(privatePem)) {
            try {
                this.privateKey = parsePrivateKey(privatePem);
                this.publicKey = StringUtils.hasText(publicPem)
                        ? checkPair(parsePublicKey(publicPem), privateKey)
                        : derivePublicKey(privateKey);
            } catch (GeneralSecurityException | IllegalArgumentException e) {
                throw new IllegalStateException("Failed to parse configured RSA keys (JWT_PRIVATE_KEY_PEM / "
                        + "JWT_PUBLIC_KEY_PEM): " + e.getMessage(), e);
            }
            log.info("Initialized RSA signing key from the configured PEM");
        } else if (StringUtils.hasText(publicPem)) {
            throw new IllegalStateException(
                    "swiftdrop.security.jwt-public-key-pem (JWT_PUBLIC_KEY_PEM) is set without "
                            + "swiftdrop.security.jwt-private-key-pem (JWT_PRIVATE_KEY_PEM): tokens cannot be signed");
        } else {
            log.warn("No RSA key configured (JWT_PRIVATE_KEY_PEM); generated a temporary 2048-bit key pair. "
                    + "Every restart invalidates all issued access tokens: configure a fixed key outside development");
            KeyPair keyPair = generateEphemeralKeyPair();
            this.publicKey = (RSAPublicKey) keyPair.getPublic();
            this.privateKey = (RSAPrivateKey) keyPair.getPrivate();
        }

        try {
            RSAKey rsaKey = new RSAKey.Builder(this.publicKey)
                    .privateKey(this.privateKey)
                    .keyUse(KeyUse.SIGNATURE)
                    .keyIDFromThumbprint()
                    .build();
            this.keyId = rsaKey.getKeyID();
            this.jwkSet = new JWKSet(rsaKey.toPublicJWK());
        } catch (JOSEException e) {
            throw new IllegalStateException("Cannot compute the key id (RFC 7638 thumbprint) of the RSA key", e);
        }
    }

    public RSAPublicKey getPublicKey() {
        return publicKey;
    }

    public RSAPrivateKey getPrivateKey() {
        return privateKey;
    }

    public String getKeyId() {
        return keyId;
    }

    public Map<String, Object> getJwksJsonObject() {
        return jwkSet.toJSONObject();
    }

    private static KeyPair generateEphemeralKeyPair() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("RSA key pair generator not available", e);
        }
    }

    private static RSAPublicKey derivePublicKey(RSAPrivateKey key) throws GeneralSecurityException {
        if (!(key instanceof RSAPrivateCrtKey crt)) {
            throw new IllegalArgumentException(
                    "the private key has no public exponent; also set jwt-public-key-pem (JWT_PUBLIC_KEY_PEM)");
        }
        return (RSAPublicKey) KeyFactory.getInstance("RSA")
                .generatePublic(new RSAPublicKeySpec(crt.getModulus(), crt.getPublicExponent()));
    }

    private static RSAPublicKey checkPair(RSAPublicKey publicKey, RSAPrivateKey privateKey) {
        boolean sameModulus = publicKey.getModulus().equals(privateKey.getModulus());
        boolean sameExponent = !(privateKey instanceof RSAPrivateCrtKey crt)
                || publicKey.getPublicExponent().equals(crt.getPublicExponent());
        if (!sameModulus || !sameExponent) {
            throw new IllegalArgumentException("jwt-public-key-pem is not the public key of jwt-private-key-pem");
        }
        return publicKey;
    }

    private static RSAPublicKey parsePublicKey(String pem) throws GeneralSecurityException {
        byte[] der = pemBody(pem, "PUBLIC KEY");
        return (RSAPublicKey) KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(der));
    }

    private static RSAPrivateKey parsePrivateKey(String pem) throws GeneralSecurityException {
        if (pem.contains("ENCRYPTED PRIVATE KEY")) {
            throw new IllegalArgumentException("encrypted private keys are not supported");
        }
        boolean pkcs1 = pem.contains("BEGIN RSA PRIVATE KEY");
        byte[] der = pemBody(pem, pkcs1 ? "RSA PRIVATE KEY" : "PRIVATE KEY");
        if (pkcs1) {
            der = wrapPkcs1(der);
        }
        return (RSAPrivateKey) KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
    }

    /**
     * Decodes the Base64 body of a PEM block. Accepts the PEM with or without its BEGIN/END lines, and with newlines
     * written as the two characters backslash-n (how secret stores and .env files usually keep multi-line values).
     */
    private static byte[] pemBody(String pem, String label) {
        String clean = pem.replace("\\n", "\n")
                .replace("-----BEGIN " + label + "-----", "")
                .replace("-----END " + label + "-----", "")
                .replaceAll("\\s+", "");
        return Base64.getDecoder().decode(clean);
    }

    /** PKCS#1 RSAPrivateKey (what "openssl genrsa" writes before OpenSSL 3) inside a PKCS#8 PrivateKeyInfo. */
    private static byte[] wrapPkcs1(byte[] pkcs1) {
        byte[] versionAndAlgorithm = {
                0x02, 0x01, 0x00,
                0x30, 0x0d, 0x06, 0x09, 0x2a, (byte) 0x86, 0x48, (byte) 0x86, (byte) 0xf7, 0x0d, 0x01, 0x01, 0x01,
                0x05, 0x00};
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.writeBytes(versionAndAlgorithm);
        body.writeBytes(der(0x04, pkcs1));
        return der(0x30, body.toByteArray());
    }

    private static byte[] der(int tag, byte[] content) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(tag);
        int length = content.length;
        if (length < 0x80) {
            out.write(length);
        } else {
            int lengthBytes = length > 0xFFFF ? 3 : length > 0xFF ? 2 : 1;
            out.write(0x80 | lengthBytes);
            for (int shift = (lengthBytes - 1) * 8; shift >= 0; shift -= 8) {
                out.write(length >> shift);
            }
        }
        out.writeBytes(content);
        return out.toByteArray();
    }
}
