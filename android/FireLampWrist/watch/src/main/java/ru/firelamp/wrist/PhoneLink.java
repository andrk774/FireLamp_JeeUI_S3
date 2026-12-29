package ru.firelamp.wrist;

import android.content.Context;

import com.google.android.gms.tasks.Tasks;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.Wearable;

import java.util.concurrent.TimeUnit;

final class PhoneLink {
    final String peer;
    final Protocol reply;

    PhoneLink(String peer, Protocol reply) {
        this.peer=peer;
        this.reply=reply;
    }

    static PhoneLink lost() {
        return new PhoneLink(null,new Protocol(Protocol.NO_PHONE));
    }

    /** RPCs only. No persistent DataItems, deferred work, address or credentials. */
    static PhoneLink call(Context context, Protocol message, String boundTo) {
        if (!message.validRequest() || (message.id != 0 && boundTo == null)) return lost();
        try {
            Node phone = Nearby.find(context, Protocol.PHONE, boundTo);
            if (phone == null) return lost();
            byte[] data = Tasks.await(Wearable.getMessageClient(context)
                    .sendRequest(phone.getId(), Protocol.PATH, message.bytes()), 5, TimeUnit.SECONDS);
            Protocol response = Protocol.decode(data);
            if (response.kind < Protocol.ON || response.kind > Protocol.UNCONFIRMED) return lost();
            if ((response.id != 0) != (message.kind == Protocol.PREPARE && response.poweredState()))
                return lost();
            return new PhoneLink(phone.getId(), response);
        } catch (Exception unavailable) {
            if (unavailable instanceof InterruptedException) Thread.currentThread().interrupt();
            return lost();
        }
    }
}
