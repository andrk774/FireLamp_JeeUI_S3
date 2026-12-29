package ru.firelamp.remote;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicBoolean;

public final class TagWriteGuardTest {
    private static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args) throws InterruptedException {
        TagWriteGuard before=new TagWriteGuard();
        check(before.cancel()&&!before.claim()&&!before.beginWrite());
        TagWriteGuard pending=new TagWriteGuard();
        check(pending.claim()&&!pending.claim()&&pending.cancel()&&!pending.beginWrite());
        TagWriteGuard active=new TagWriteGuard();
        check(!active.beginWrite()&&active.claim()&&active.beginWrite());
        check(!active.cancel()&&!active.claim()&&!active.beginWrite());
        for(int n=0;n<100;n++){
            TagWriteGuard session=new TagWriteGuard();
            check(session.claim());
            CountDownLatch gate=new CountDownLatch(1);
            AtomicBoolean committed=new AtomicBoolean();
            Thread worker=new Thread(()->{
                try{gate.await();}catch(InterruptedException e){throw new AssertionError(e);}
                committed.set(session.beginWrite());
            });
            worker.start();gate.countDown();
            boolean cancelled=session.cancel();
            worker.join();
            check(cancelled!=committed.get());
            check(!session.claim()&&!session.beginWrite());
        }
        System.out.println("NFC write guard and cancellation races OK");
    }
}
