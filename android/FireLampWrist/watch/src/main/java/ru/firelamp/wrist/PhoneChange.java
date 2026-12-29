package ru.firelamp.wrist;

import androidx.wear.tiles.TileService;

import com.google.android.gms.wearable.CapabilityInfo;
import com.google.android.gms.wearable.WearableListenerService;

public final class PhoneChange extends WearableListenerService {
    @Override public void onCapabilityChanged(CapabilityInfo capability) {
        if (Protocol.PHONE.equals(capability.getName()))
            TileService.getUpdater(this).requestUpdate(LampTile.class);
    }
}
