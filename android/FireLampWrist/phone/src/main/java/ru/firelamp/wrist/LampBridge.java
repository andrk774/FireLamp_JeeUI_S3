package ru.firelamp.wrist;

import android.os.SystemClock;

import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.TaskCompletionSource;
import com.google.android.gms.tasks.Tasks;
import com.google.android.gms.wearable.WearableListenerService;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

public final class LampBridge extends WearableListenerService {
    private static final ThreadPoolExecutor SERIAL = new ThreadPoolExecutor(
            0, 1, 10, TimeUnit.SECONDS, new ArrayBlockingQueue<>(3));

    @Override public Task<byte[]> onRequest(String nodeId, String path, byte[] request) {
        Protocol message = Protocol.decode(request);
        Access access = Access.get(this);
        Gateway.Target target = access.current();
        if (!Protocol.PATH.equals(path) || !message.validRequest() ||
                target == null || !target.peer.equals(nodeId)) {
            return Tasks.forResult(new Protocol(Protocol.DISABLED).bytes());
        }
        long start = SystemClock.elapsedRealtime();
        TaskCompletionSource<byte[]> reply = new TaskCompletionSource<>();
        try {
            SERIAL.execute(() -> {
                try {
                    reply.setResult(dispatch(access, target, nodeId, message, start).bytes());
                } catch (Exception failure) {
                    if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
                    reply.setException(failure);
                }
            });
        } catch (RejectedExecutionException busy) {
            return Tasks.forResult(new Protocol(Protocol.UNCONFIRMED).bytes());
        }
        return reply.getTask();
    }

    private Protocol dispatch(Access access, Gateway.Target target, String nodeId, Protocol message,
                              long start) throws Exception {
        if (SystemClock.elapsedRealtime()-start > 1500 || access.current()!=target)
            return new Protocol(Protocol.EXPIRED);
        if (Nearby.find(getApplicationContext(), Protocol.WATCH, nodeId)==null)
            return new Protocol(Protocol.NO_PHONE);
        if (access.current()!=target || SystemClock.elapsedRealtime()-start > 2500)
            return new Protocol(Protocol.EXPIRED);
        return access.gateway.handle(nodeId, message);
    }
}
