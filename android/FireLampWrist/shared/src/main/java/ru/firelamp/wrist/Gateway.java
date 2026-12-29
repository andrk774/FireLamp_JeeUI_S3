package ru.firelamp.wrist;

import java.io.IOException;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

import static ru.firelamp.wrist.Protocol.*;

/** Serializes watch requests. The owner independently revokes access on the phone. */
final class Gateway {
    static final class Target {
        final String host, peer;
        Target(String host, String peer) {
            if (!local(host) || peer == null || peer.isEmpty()) throw new IllegalArgumentException();
            this.host = host;
            this.peer = peer;
        }
    }

    interface Lamp {
        boolean state(String ip) throws IOException;
        void power(String ip, boolean on) throws IOException;
    }

    private final Supplier<Target> current;
    private final Lamp lamp;
    private final LongSupplier time, nextId;
    private Target prepared;
    private long issued, ticket;
    private boolean before;

    Gateway(Supplier<Target> current, Lamp lamp, LongSupplier time, LongSupplier nextId) {
        this.current = current;
        this.lamp = lamp;
        this.time = time;
        this.nextId = nextId;
    }

    private boolean valid(Target t) {
        long age = time.getAsLong()-issued;
        return current.get() == t && age >= 0 && age < CONFIRM_MS;
    }

    synchronized Protocol handle(String node, Protocol message) {
        Target target = current.get();
        if (target == null || !target.peer.equals(node) || !message.validRequest()) {
            return new Protocol(DISABLED);
        }
        boolean sent = false;
        try {
            if (message.kind == READ || message.kind == PREPARE) {
                boolean on = lamp.state(target.host);
                if (current.get() != target) return new Protocol(DISABLED);
                byte state = on ? ON : OFF;
                if (message.kind == READ) return new Protocol(state);
                prepared = target;
                before = on;
                issued = time.getAsLong();
                ticket = nextId.getAsLong();
                if (ticket == 0) ticket = 1;
                return new Protocol(state, ticket);
            }

            boolean want = message.kind == TURN_ON;
            if (target != prepared || message.id != ticket || before == want || !valid(target)) {
                return new Protocol(EXPIRED);
            }
            prepared = null; // consume before I/O, even on failure
            boolean already = lamp.state(target.host) == want;
            if (!valid(target)) return new Protocol(EXPIRED);
            if (!already) {
                sent = true;
                lamp.power(target.host, want);
                if (target != current.get()) return new Protocol(DISABLED);
                if (lamp.state(target.host) != want) return new Protocol(UNCONFIRMED);
            }
            return new Protocol(want ? ON : OFF);
        } catch (IOException failure) {
            return new Protocol(sent ? UNCONFIRMED : UNREACHABLE);
        }
    }
}
