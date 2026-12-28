package ru.firelamp.remote;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Only the native HTTP client can access plaintext credentials. */
final class SecretStore {
    private static final String ALIAS = "firelamp.remote.credentials.v1";
    private static final Pattern VALID = Pattern.compile("[a-zA-Z0-9_-]{1,128}");
    private static final Object LOCK = new Object();
    private final SharedPreferences storage;

    SecretStore(Context context) {
        storage = context.getSharedPreferences("projects-private", Context.MODE_PRIVATE);
    }

    private static void check(String id) throws GeneralSecurityException {
        if (id == null || !VALID.matcher(id).matches()) throw new GeneralSecurityException();
    }

    private static SecretKey master(boolean create) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey)ks.getKey(ALIAS, null);
        if (!create) throw new GeneralSecurityException();
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }

    boolean save(String id, String value) throws Exception {
        check(id);
        if (value == null || value.isEmpty() || value.length() > 1024) return false;
        synchronized (LOCK) {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, master(true));
            byte[] iv = cipher.getIV();
            if (iv.length != 12) return false;
            cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] record = ByteBuffer.allocate(12 + encrypted.length).put(iv).put(encrypted).array();
            return storage.edit().putString(id, Base64.encodeToString(record, Base64.NO_WRAP)).commit();
        }
    }

    String read(String id) throws Exception {
        check(id);
        synchronized (LOCK) {
            String encoded = storage.getString(id, null);
            if (encoded == null) return null;
            byte[] record = Base64.decode(encoded, Base64.NO_WRAP);
            if (record.length <= 28) throw new GeneralSecurityException();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, master(false), new GCMParameterSpec(128, record, 0, 12));
            cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(record, 12, record.length - 12), StandardCharsets.UTF_8);
        }
    }

    boolean delete(String id) throws Exception {
        check(id);
        synchronized (LOCK) {
            return storage.edit().remove(id).commit();
        }
    }
}
