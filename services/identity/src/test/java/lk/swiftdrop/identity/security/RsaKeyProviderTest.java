package lk.swiftdrop.identity.security;

import com.nimbusds.jwt.SignedJWT;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.time.Clock;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import lk.swiftdrop.identity.config.AppProperties;
import lk.swiftdrop.identity.domain.Role;
import lk.swiftdrop.identity.domain.User;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RsaKeyProviderTest {

    private static KeyPair keyPair;
    private static KeyPair otherKeyPair;

    @BeforeAll
    static void generateKeys() throws Exception {
        keyPair = newKeyPair();
        otherKeyPair = newKeyPair();
    }

    @Test
    void thumbprintHelperMatchesTheRfc7638Example() throws Exception {
        String n = "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiF"
                + "V4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0"
                + "zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-cs"
                + "FCur-kEgU8awapJzKnqDKgw";
        RSAPublicKey rfcKey = (RSAPublicKey) KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(
                new BigInteger(1, Base64.getUrlDecoder().decode(n)), BigInteger.valueOf(65537)));

        assertThat(thumbprint(rfcKey)).isEqualTo("NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs");
    }

    @Test
    void keyIdIsTheRfc7638ThumbprintOfThePublicKey() throws Exception {
        RsaKeyProvider provider = new RsaKeyProvider(properties("", ""));

        assertThat(provider.getKeyId()).isEqualTo(thumbprint(provider.getPublicKey()));
        assertThat(provider.getJwksJsonObject().toString()).contains(provider.getKeyId());
    }

    @Test
    void differentTemporaryKeysGetDifferentKeyIds() {
        RsaKeyProvider first = new RsaKeyProvider(properties("", ""));
        RsaKeyProvider second = new RsaKeyProvider(properties("", ""));

        assertThat(first.getKeyId()).isNotEqualTo(second.getKeyId());
    }

    @Test
    void configuredKeyKeepsItsIdAndKeepsVerifyingTokensAfterARestart() {
        AppProperties properties = properties(privatePem(keyPair), "");
        RsaKeyProvider beforeRestart = new RsaKeyProvider(properties);
        RsaKeyProvider afterRestart = new RsaKeyProvider(properties);
        User user = User.register("Kasun Silva", "kasun@example.com", null, "hash", Role.CUSTOMER, Instant.now());

        String token = new JwtService(beforeRestart, properties, Clock.systemUTC())
                .generateAccessToken(user, UUID.randomUUID());
        SignedJWT verified = new JwtService(afterRestart, properties, Clock.systemUTC()).parseAndVerify(token);

        assertThat(afterRestart.getKeyId()).isEqualTo(beforeRestart.getKeyId());
        assertThat(afterRestart.getPublicKey()).isEqualTo(keyPair.getPublic());
        assertThat(verified).isNotNull();
        assertThat(verified.getHeader().getKeyID()).isEqualTo(beforeRestart.getKeyId());
    }

    @Test
    void publicKeyIsDerivedFromThePrivateKey() {
        RsaKeyProvider provider = new RsaKeyProvider(properties(privatePem(keyPair), ""));

        assertThat(provider.getPublicKey()).isEqualTo(keyPair.getPublic());
        assertThat(provider.getPrivateKey()).isEqualTo(keyPair.getPrivate());
    }

    @Test
    void matchingPublicKeyIsAccepted() {
        RsaKeyProvider provider = new RsaKeyProvider(properties(privatePem(keyPair), publicPem(keyPair)));

        assertThat(provider.getPublicKey()).isEqualTo(keyPair.getPublic());
    }

    @Test
    void publicKeyOfAnotherKeyIsRejected() {
        AppProperties properties = properties(privatePem(keyPair), publicPem(otherKeyPair));

        assertThatThrownBy(() -> new RsaKeyProvider(properties))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("not the public key of");
    }

    @Test
    void publicKeyWithoutPrivateKeyIsRejectedInsteadOfFallingBackToATemporaryKey() {
        AppProperties properties = properties("", publicPem(keyPair));

        assertThatThrownBy(() -> new RsaKeyProvider(properties))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("JWT_PRIVATE_KEY_PEM");
    }

    @Test
    void pemWithEscapedNewlinesFromAnEnvironmentVariableIsAccepted() {
        String oneLine = privatePem(keyPair).replace("\n", "\\n");

        RsaKeyProvider provider = new RsaKeyProvider(properties(oneLine, publicPem(keyPair).replace("\n", "\\n")));

        assertThat(oneLine).doesNotContain("\n");
        assertThat(provider.getPublicKey()).isEqualTo(keyPair.getPublic());
    }

    @Test
    void pkcs1PemFromOlderOpenSslIsAccepted() {
        byte[] pkcs8 = keyPair.getPrivate().getEncoded();
        // a 2048-bit PKCS#8 key has a fixed 26 byte header in front of the PKCS#1 RSAPrivateKey
        byte[] pkcs1 = Arrays.copyOfRange(pkcs8, 26, pkcs8.length);
        String pem = pem("RSA PRIVATE KEY", pkcs1);

        RsaKeyProvider provider = new RsaKeyProvider(properties(pem, ""));

        assertThat(pem).startsWith("-----BEGIN RSA PRIVATE KEY-----");
        assertThat(provider.getPrivateKey()).isEqualTo(keyPair.getPrivate());
        assertThat(provider.getPublicKey()).isEqualTo(keyPair.getPublic());
    }

    @Test
    void garbageIsRejectedWithAClearMessage() {
        AppProperties properties = properties("this is not a key", "");

        assertThatThrownBy(() -> new RsaKeyProvider(properties))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Failed to parse configured RSA keys");
    }

    @Test
    void encryptedPrivateKeysAreRejected() {
        String encrypted = "-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----";

        assertThatThrownBy(() -> new RsaKeyProvider(properties(encrypted, "")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("encrypted private keys are not supported");
    }

    private static AppProperties properties(String privatePem, String publicPem) {
        AppProperties.Security security = new AppProperties.Security("swiftdrop-identity", privatePem, publicPem,
                900, 7, 30, "test-token", List.of(), 5, 15, 4);
        return new AppProperties(security, new AppProperties.GoogleOAuth("", "", "", "", "http://localhost:4201"),
                new AppProperties.Recovery(15, "http://localhost:4200"), new AppProperties.Cookies(false));
    }

    private static KeyPair newKeyPair() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        return generator.generateKeyPair();
    }

    private static String privatePem(KeyPair pair) {
        return pem("PRIVATE KEY", pair.getPrivate().getEncoded());
    }

    private static String publicPem(KeyPair pair) {
        return pem("PUBLIC KEY", pair.getPublic().getEncoded());
    }

    private static String pem(String label, byte[] der) {
        String body = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII)).encodeToString(der);
        return "-----BEGIN " + label + "-----\n" + body + "\n-----END " + label + "-----\n";
    }

    /** RFC 7638 section 3: SHA-256 over the required members in lexicographic order, base64url without padding. */
    private static String thumbprint(RSAPublicKey key) throws Exception {
        Base64.Encoder base64Url = Base64.getUrlEncoder().withoutPadding();
        String json = "{\"e\":\"" + base64Url.encodeToString(unsigned(key.getPublicExponent()))
                + "\",\"kty\":\"RSA\",\"n\":\"" + base64Url.encodeToString(unsigned(key.getModulus())) + "\"}";
        return base64Url.encodeToString(MessageDigest.getInstance("SHA-256").digest(json.getBytes(StandardCharsets.UTF_8)));
    }

    private static byte[] unsigned(BigInteger value) {
        byte[] bytes = value.toByteArray();
        return bytes[0] == 0 ? Arrays.copyOfRange(bytes, 1, bytes.length) : bytes;
    }
}
