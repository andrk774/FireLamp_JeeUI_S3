package ru.firelamp.remote;

import java.io.IOException;

/** Only write an explicit target based on a fresh read. Never retry an uncertain write. */
final class TilePower {
    interface Lamp {
        boolean read() throws Exception;
        void send(boolean target) throws Exception;
    }
    static boolean switchOnce(Lamp lamp) throws Exception {
        boolean target = !lamp.read();
        lamp.send(target);
        for (int i=0; i<3; ++i) {
            Thread.sleep(180);
            if (lamp.read()==target) return target;
        }
        throw new IOException("Unconfirmed state");
    }
}
