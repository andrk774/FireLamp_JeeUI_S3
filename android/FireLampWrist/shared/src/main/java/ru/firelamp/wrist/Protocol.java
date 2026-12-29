package ru.firelamp.wrist;

import java.nio.ByteBuffer;

/** The only data crossing the watch link are a message code and a single-use confirmation ID. */
final class Protocol {
    static final String PATH = "/firelamp/power/v1";
    static final String PHONE = "firelamp_wrist_phone_v1";
    static final String WATCH = "firelamp_wrist_watch_v1";
    static final long CONFIRM_MS = 20_000;

    static final byte READ = 1, PREPARE = 2, TURN_ON = 3, TURN_OFF = 4;
    static final byte ON = 10, OFF = 11, DISABLED = 12, UNREACHABLE = 13,
            EXPIRED = 14, NO_PHONE = 15, UNCONFIRMED = 16;

    final byte kind;
    final long id;

    Protocol(byte kind) { this(kind, 0); }
    Protocol(byte kind, long id) { this.kind = kind; this.id = id; }

    byte[] bytes() { return ByteBuffer.allocate(9).put(kind).putLong(id).array(); }

    static Protocol decode(byte[] data) {
        if (data == null || data.length != 9) return new Protocol(NO_PHONE);
        ByteBuffer wire = ByteBuffer.wrap(data);
        return new Protocol(wire.get(), wire.getLong());
    }

    boolean validRequest() {
        if (kind == READ || kind == PREPARE) return id == 0;
        return (kind == TURN_ON || kind == TURN_OFF) && id != 0;
    }

    boolean poweredState() { return kind == ON || kind == OFF; }

    Protocol confirmed() {
        if (!poweredState() || id == 0) throw new IllegalStateException("Нет актуального подтверждения");
        return new Protocol(kind == ON ? TURN_OFF : TURN_ON, id);
    }

    String label() {
        switch (kind) {
            case ON: return "Включена";
            case OFF: return "Выключена";
            case DISABLED: return "Нет доступа";
            case UNREACHABLE: return "Нет лампы";
            case EXPIRED: return "Обновите";
            case UNCONFIRMED: return "Нет ответа";
            default: return "Нет связи";
        }
    }

    static boolean local(String value) {
        if (value == null || value.length() > 15) return false;
        String[] parts = value.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] a = new int[4];
        for (int i = 0; i < a.length; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) return false;
            a[i] = Integer.parseInt(parts[i]);
            if (a[i] > 255) return false;
        }
        if (a[3] == 0 || a[3] == 255) return false;
        return a[0] == 10 || (a[0] == 192 && a[1] == 168) ||
                (a[0] == 172 && a[1] >= 16 && a[1] <= 31);
    }
}
