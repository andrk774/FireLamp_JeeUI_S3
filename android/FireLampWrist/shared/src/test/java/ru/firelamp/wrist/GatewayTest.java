package ru.firelamp.wrist;

import java.io.IOException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.Test;

import static org.junit.Assert.*;
import static ru.firelamp.wrist.Protocol.*;

public class GatewayTest {
    final String host = "192.168.3.27";
    final String peer = "watch-1";
    final AtomicReference<Gateway.Target> grants = new AtomicReference<>();
    final AtomicLong elapsed = new AtomicLong(100);
    final AtomicLong ids = new AtomicLong(15);

    final class Lamp implements Gateway.Lamp {
        int gets, writes;
        boolean state, dropRead, dropCommand, ignore, revokeOnRead;
        @Override public boolean state(String ip) throws IOException {
            assertEquals(host,ip);
            gets++;
            if (dropRead) throw new IOException();
            if (revokeOnRead) grants.set(null);
            return state;
        }
        @Override public void power(String ip, boolean value) throws IOException {
            assertEquals(host,ip);
            writes++;
            if (dropCommand) throw new IOException();
            if (!ignore) state=value;
        }
    }

    final Lamp lamp = new Lamp();
    final Gateway bridge = new Gateway(grants::get,lamp,elapsed::get,ids::incrementAndGet);
    void allow() { grants.set(new Gateway.Target(host,peer)); }
    Protocol send(Protocol request) {
        Protocol reply=bridge.handle(peer,Protocol.decode(request.bytes()));
        return Protocol.decode(reply.bytes());
    }
    Protocol prepare() { return send(new Protocol(PREPARE)); }

    @Test public void individualLanAddresses() {
        for (String good : new String[]{"10.1.0.1","172.16.1.3","172.31.255.254",host})
            assertTrue(good, local(good));
        for (String bad : new String[]{null,"","10.0.0.0","172.15.1.3","172.32.1.3","192.169.1.10",
                "192.168.1.255","10.1.1.256","10.0.1","10.00.1.3","10.0.0.1\n","10.0.0.1:80",
                "10.0.0.1/path","lamp.local","127.0.0.1","::1","8.8.8.8","10.0.0.1@host"})
            assertFalse(bad, local(bad));
    }

    @Test public void defaultDenyAndWrongWatchUseNoHttp() {
        assertEquals(DISABLED,prepare().kind);
        allow();
        assertEquals(DISABLED,bridge.handle("other",new Protocol(READ)).kind);
        assertEquals(0,lamp.gets);
        assertEquals(0,lamp.writes);
    }

    @Test public void noActionForMalformedWireFormat() {
        allow();
        for (byte[] raw : new byte[][]{null,new byte[0],new byte[8],new byte[10],
                new Protocol(READ,7).bytes(),new Protocol(TURN_OFF).bytes(),new Protocol(OFF).bytes()})
            assertEquals(DISABLED,bridge.handle(peer,Protocol.decode(raw)).kind);
        assertEquals(0,lamp.gets);
    }

    @Test public void tileCannotChangePower() {
        allow();
        Protocol observed=send(new Protocol(READ));
        assertEquals(9,observed.bytes().length);
        assertEquals(OFF,observed.kind);
        assertEquals(0L,observed.id);
        assertThrows(IllegalStateException.class,observed::confirmed);
        assertEquals(0,lamp.writes);
    }

    @Test public void confirmationConsumedOncePerDirection() {
        allow();
        Protocol action=prepare().confirmed();
        assertEquals(0,lamp.writes);
        assertEquals(ON,send(action).kind);
        assertEquals(EXPIRED,send(action).kind);
        assertEquals(1,lamp.writes);
        assertEquals(OFF,send(prepare().confirmed()).kind);
        assertEquals(2,lamp.writes);
        assertEquals(6,lamp.gets);
    }

    @Test public void interveningTileReadDoesNotStealConfirmation() {
        allow();
        Protocol choice=prepare();
        send(new Protocol(READ));
        assertEquals(ON,send(choice.confirmed()).kind);
    }

    @Test public void supersededAndWrongDirection() {
        allow();
        Protocol old=prepare();
        Protocol next=prepare();
        assertEquals(EXPIRED,send(old.confirmed()).kind);
        assertEquals(EXPIRED,send(new Protocol(TURN_OFF,next.id)).kind);
        assertEquals(0,lamp.writes);
    }

    @Test public void staleAndClockResetFailClosed() {
        allow();
        Protocol choice=prepare();
        elapsed.addAndGet(CONFIRM_MS);
        assertEquals(EXPIRED,send(choice.confirmed()).kind);
        choice=prepare();
        elapsed.set(0);
        assertEquals(EXPIRED,send(choice.confirmed()).kind);
        assertEquals(0,lamp.writes);
    }

    @Test public void revokeEvenForSameAddressRequiresNewApproval() {
        allow();
        Protocol action=prepare().confirmed();
        grants.set(null);
        assertEquals(DISABLED,send(action).kind);
        allow();
        assertEquals(EXPIRED,send(action).kind);
        assertEquals(0,lamp.writes);
    }

    @Test public void revokeDuringRefreshStopsWrite() {
        allow();
        Protocol action=prepare().confirmed();
        lamp.revokeOnRead=true;
        assertEquals(EXPIRED,send(action).kind);
        assertEquals(0,lamp.writes);
    }

    @Test public void duplicateActionFromAnotherClientNeedsNoWrite() {
        allow();
        Protocol action=prepare().confirmed();
        lamp.state=true;
        assertEquals(ON,send(action).kind);
        assertEquals(0,lamp.writes);
    }

    @Test public void errorIsNotOffAndNoImplicitRetry() {
        allow();
        lamp.dropRead=true;
        assertEquals(UNREACHABLE,prepare().kind);
        lamp.dropRead=false;
        lamp.dropCommand=true;
        Protocol action=prepare().confirmed();
        assertEquals(UNCONFIRMED,send(action).kind);
        assertEquals(EXPIRED,send(action).kind);
        assertEquals(1,lamp.writes);
        assertEquals("Нет связи",Protocol.decode(null).label());
    }


    @Test public void successRequiresRealPowerState() {
        allow();
        lamp.ignore=true;
        assertEquals(UNCONFIRMED,send(prepare().confirmed()).kind);
    }
}
