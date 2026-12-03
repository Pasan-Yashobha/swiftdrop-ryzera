package lk.swiftdrop.courier.storage;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.stream.Stream;
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.DeflaterOutputStream;
import javax.imageio.ImageIO;
import lk.swiftdrop.courier.common.BadRequestException;
import lk.swiftdrop.courier.config.AppProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * M-10: the size of a picture comes from its header, and a picture above the pixel budget is refused before a pixel
 * is decoded. A few kilobytes of PNG can declare hundreds of megapixels; fully decoding such a file used to take
 * gigabytes of memory.
 */
class ProofImageValidatorTest {

    private static final String TOO_LARGE = "megapixels";

    private static ProofImageValidator.ValidatedImage validate(String contentType, byte[] bytes) throws IOException {
        return ProofImageValidator.validate(contentType, new ByteArrayInputStream(bytes), bytes.length);
    }

    // ── PNG ─────────────────────────────────────────────────────────────────────────────────────────

    @Test
    void aPngWithinThePixelBudgetIsAccepted() throws IOException {
        assertThat(validate("image/png", pngOf(2, 2, true)).extension()).isEqualTo(".png");
        // exactly 25 megapixels: the largest accepted picture
        byte[] atTheLimit = pngOf(5000, 5000, true);
        assertThat(atTheLimit.length).isLessThan(ProofImageValidator.MAX_BYTES);
        assertThat(validate("image/png", atTheLimit).extension()).isEqualTo(".png");
    }

    @Test
    void aValidPngOneRowOverThePixelBudgetIsRefused() {
        byte[] oneRowTooMany = pngOf(5000, 5001, true);
        assertThat(oneRowTooMany.length).isLessThan(ProofImageValidator.MAX_BYTES);

        assertThatThrownBy(() -> validate("image/png", oneRowTooMany))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
    }

    @Test
    void aPngThatOnlyDeclaresAHugePictureIsRefusedByItsHeaderAlone() {
        // 900 megapixels in an IHDR and nothing else: refused for its size, not for being undecodable
        byte[] bomb = pngOf(30_000, 30_000, false);
        assertThat(bomb.length).isLessThan(100);

        assertThatThrownBy(() -> validate("image/png", bomb))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
    }

    @Test
    void aTinyPngWithHugeDimensionsAndRealImageDataIsRefused() {
        // 100 megapixels of zeros compress to about 100 KB: the shape of a real decompression bomb
        byte[] bomb = pngOf(10_000, 10_000, true);
        assertThat(bomb.length).isLessThan(ProofImageValidator.MAX_BYTES);

        assertThatThrownBy(() -> validate("image/png", bomb))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
    }

    // ── JPEG ────────────────────────────────────────────────────────────────────────────────────────

    @Test
    void aJpegWithinThePixelBudgetIsAccepted() throws IOException {
        assertThat(validate("image/jpeg", ProofImages.jpeg()).extension()).isEqualTo(".jpg");
        assertThat(validate("image/jpeg", jpegOf(5000, 5000)).extension()).isEqualTo(".jpg");
    }

    @Test
    void aValidJpegOverThePixelBudgetIsRefused() throws IOException {
        byte[] tooLarge = jpegOf(5001, 5000);

        assertThatThrownBy(() -> validate("image/jpeg", tooLarge))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
    }

    @Test
    void aJpegThatOnlyDeclaresAHugePictureIsRefusedByItsHeaderAlone() {
        byte[] bomb = jpegHeader(30_000, 30_000);

        assertThatThrownBy(() -> validate("image/jpeg", bomb))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
    }

    // ── WebP (no decoder in the JDK: the declared size is read from the container) ─────────────────

    @Test
    void aWebpWithinThePixelBudgetIsAccepted() throws IOException {
        assertThat(validate("image/webp", ProofImages.webp()).extension()).isEqualTo(".webp");
        assertThat(validate("image/webp", webpLossless(2, 2)).extension()).isEqualTo(".webp");
        assertThat(validate("image/webp", webpExtended(2, 2)).extension()).isEqualTo(".webp");
    }

    @Test
    void aWebpThatDeclaresMoreThanThePixelBudgetIsRefused() {
        byte[] lossy = ProofImages.webp();
        // the VP8 frame header holds 14 bit width and height at offsets 26 and 28
        lossy[26] = (byte) 0xFF;
        lossy[27] = 0x3F;
        lossy[28] = (byte) 0xFF;
        lossy[29] = 0x3F;

        assertThatThrownBy(() -> validate("image/webp", lossy)).isInstanceOf(BadRequestException.class)
                .hasMessageContaining(TOO_LARGE);
        assertThatThrownBy(() -> validate("image/webp", webpLossless(16_384, 16_384)))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
        assertThatThrownBy(() -> validate("image/webp", webpExtended(30_000, 30_000)))
                .isInstanceOf(BadRequestException.class).hasMessageContaining(TOO_LARGE);
    }

    // ── the storage service refuses them before anything is stored ─────────────────────────────────

    @Test
    void storageRefusesAPictureAboveTheBudgetAndStoresNothing(@TempDir Path directory) throws IOException {
        var storage = new FileSystemProofStorageService(new AppProperties(null, null, null,
                new AppProperties.Storage("local", directory.toString(), null, null, null), null));
        byte[] bomb = pngOf(30_000, 30_000, false);

        assertThatThrownBy(() -> storage.storeProofPhoto(UUID.randomUUID(), "bomb.png", "image/png",
                new ByteArrayInputStream(bomb), bomb.length)).isInstanceOf(BadRequestException.class);

        try (Stream<Path> files = Files.walk(directory)) {
            assertThat(files.filter(Files::isRegularFile)).isEmpty();
        }
    }

    @Test
    void theBudgetIsDocumentedAs25Megapixels() {
        assertThat(ProofImageValidator.MAX_PIXELS).isEqualTo(25_000_000L);
        assertThatCode(() -> validate("image/png", ProofImages.png())).doesNotThrowAnyException();
    }

    // ── test images ─────────────────────────────────────────────────────────────────────────────────

    private static byte[] jpegOf(int width, int height) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_BYTE_GRAY), "jpg", out);
        return out.toByteArray();
    }

    /** SOI, a baseline frame header declaring the size, a scan header and EOI: all a reader needs for the size. */
    private static byte[] jpegHeader(int width, int height) {
        ByteBuffer buffer = ByteBuffer.allocate(64);
        buffer.put(new byte[] {(byte) 0xFF, (byte) 0xD8});
        buffer.put(new byte[] {(byte) 0xFF, (byte) 0xC0, 0x00, 0x0B, 0x08});
        buffer.putShort((short) height).putShort((short) width);
        buffer.put(new byte[] {0x01, 0x01, 0x11, 0x00});
        buffer.put(new byte[] {(byte) 0xFF, (byte) 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00});
        buffer.put(new byte[] {0x00, (byte) 0xFF, (byte) 0xD9});
        return java.util.Arrays.copyOf(buffer.array(), buffer.position());
    }

    /** An 8-bit gray PNG whose image data is all zeros: valid, tiny for its size, no big allocation to build. */
    private static byte[] pngOf(int width, int height, boolean withImageData) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            out.write(new byte[] {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
            ByteBuffer header = ByteBuffer.allocate(13).putInt(width).putInt(height).put(new byte[] {8, 0, 0, 0, 0});
            chunk(out, "IHDR", header.array());
            if (withImageData) {
                ByteArrayOutputStream compressed = new ByteArrayOutputStream();
                try (OutputStream zlib = new DeflaterOutputStream(compressed, new Deflater(Deflater.BEST_COMPRESSION))) {
                    byte[] row = new byte[width + 1];
                    for (int y = 0; y < height; y++) {
                        zlib.write(row);
                    }
                }
                chunk(out, "IDAT", compressed.toByteArray());
            }
            chunk(out, "IEND", new byte[0]);
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void chunk(OutputStream out, String type, byte[] data) throws IOException {
        byte[] typeBytes = type.getBytes(StandardCharsets.US_ASCII);
        CRC32 crc = new CRC32();
        crc.update(typeBytes);
        crc.update(data);
        out.write(ByteBuffer.allocate(4).putInt(data.length).array());
        out.write(typeBytes);
        out.write(data);
        out.write(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
    }

    private static byte[] webpLossless(int width, int height) {
        int w = width - 1;
        int h = height - 1;
        byte[] frame = {0x2F, (byte) w, (byte) ((w >> 8) & 0x3F | (h & 0x03) << 6), (byte) (h >> 2), (byte) ((h >> 10) & 0x0F), 0};
        return riff(webpChunk("VP8L", frame, 5));
    }

    private static byte[] webpExtended(int width, int height) {
        byte[] canvas = new byte[10];
        int w = width - 1;
        int h = height - 1;
        canvas[4] = (byte) w;
        canvas[5] = (byte) (w >> 8);
        canvas[6] = (byte) (w >> 16);
        canvas[7] = (byte) h;
        canvas[8] = (byte) (h >> 8);
        canvas[9] = (byte) (h >> 16);
        byte[] sample = ProofImages.webp();
        // the VP8 chunk of the sample image follows the extended header
        return riff(webpChunk("VP8X", canvas, 10), java.util.Arrays.copyOfRange(sample, 12, sample.length));
    }

    private static byte[] webpChunk(String type, byte[] data, int size) {
        ByteBuffer buffer = ByteBuffer.allocate(8 + data.length).order(ByteOrder.LITTLE_ENDIAN);
        buffer.put(type.getBytes(StandardCharsets.US_ASCII)).putInt(size).put(data);
        return buffer.array();
    }

    private static byte[] riff(byte[]... chunks) {
        int length = 4;
        for (byte[] chunk : chunks) {
            length += chunk.length;
        }
        ByteBuffer buffer = ByteBuffer.allocate(8 + length).order(ByteOrder.LITTLE_ENDIAN);
        buffer.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(length).put("WEBP".getBytes(StandardCharsets.US_ASCII));
        for (byte[] chunk : chunks) {
            buffer.put(chunk);
        }
        return buffer.array();
    }
}
