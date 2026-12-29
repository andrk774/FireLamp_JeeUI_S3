package ru.firelamp.wrist;

import android.content.Context;

import com.google.android.gms.tasks.Tasks;
import com.google.android.gms.wearable.CapabilityClient;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.Wearable;

import java.util.concurrent.TimeUnit;

final class Nearby {
    /** Never select a remote/cellular route or a different watch implicitly. */
    static Node find(Context context, String capability, String expected) throws Exception {
        Node chosen = null;
        for (Node node : Tasks.await(Wearable.getCapabilityClient(context)
                .getCapability(capability, CapabilityClient.FILTER_REACHABLE),
                1500, TimeUnit.MILLISECONDS).getNodes()) {
            if (!node.isNearby() || (expected != null && !expected.equals(node.getId()))) continue;
            if (chosen != null) throw new IllegalStateException("Найдено несколько устройств");
            chosen = node;
        }
        return chosen;
    }
}
