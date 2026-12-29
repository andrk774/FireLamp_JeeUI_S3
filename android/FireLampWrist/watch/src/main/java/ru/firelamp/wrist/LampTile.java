package ru.firelamp.wrist;

import android.os.SystemClock;

import androidx.concurrent.futures.CallbackToFutureAdapter;
import androidx.wear.protolayout.ActionBuilders;
import androidx.wear.protolayout.ModifiersBuilders;
import androidx.wear.protolayout.ResourceBuilders;
import androidx.wear.protolayout.TimelineBuilders;
import androidx.wear.tiles.EventBuilders;
import androidx.wear.tiles.RequestBuilders;
import androidx.wear.tiles.TileBuilders;
import androidx.wear.tiles.TileService;

import com.google.common.util.concurrent.ListenableFuture;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static androidx.wear.protolayout.ColorBuilders.argb;
import static androidx.wear.protolayout.DimensionBuilders.*;
import static androidx.wear.protolayout.LayoutElementBuilders.*;

public final class LampTile extends TileService {
    private static final String VERSION = "1";
    private static volatile long lastRead;
    private static final ExecutorService IO = Executors.newFixedThreadPool(2);

    @Override protected ListenableFuture<TileBuilders.Tile> onTileRequest(RequestBuilders.TileRequest request) {
        int width = request.getDeviceConfiguration().getScreenWidthDp();
        return CallbackToFutureAdapter.getFuture(completer -> {
            IO.execute(() -> {
                try {
                    lastRead = SystemClock.elapsedRealtime();
                    PhoneLink state = PhoneLink.call(getApplicationContext(),new Protocol(Protocol.READ),null);
                    completer.set(build(state.reply, width));
                } catch (RuntimeException unavailable) {
                    completer.setException(unavailable);
                }
            });
            return "FireLamp status";
        });
    }

    @Override protected void onTileEnterEvent(EventBuilders.TileEnterEvent event) {
        if (SystemClock.elapsedRealtime()-lastRead > 12_000)
            getUpdater(this).requestUpdate(LampTile.class);
    }

    @Override protected ListenableFuture<ResourceBuilders.Resources> onTileResourcesRequest(
            RequestBuilders.ResourcesRequest request) {
        return CallbackToFutureAdapter.getFuture(c -> {
            c.set(new ResourceBuilders.Resources.Builder().setVersion(VERSION).build());
            return "FireLamp resources";
        });
    }

    private TileBuilders.Tile build(Protocol response, int width) {
        TimelineBuilders.Timeline.Builder timeline = new TimelineBuilders.Timeline.Builder();
        boolean small = width < 184;
        // Keep the disconnected state until the next check. Never show an old power
        // reading indefinitely if a background connectivity notification was missed.
        if (response.poweredState()) {
            long now = System.currentTimeMillis();
            timeline.addTimelineEntry(new TimelineBuilders.TimelineEntry.Builder()
                    .setValidity(new TimelineBuilders.TimeInterval.Builder()
                            .setStartMillis(now-1000).setEndMillis(now+120_000).build())
                    .setLayout(layout(response,small)).build());
            response = new Protocol(Protocol.EXPIRED);
        }
        timeline.addTimelineEntry(new TimelineBuilders.TimelineEntry.Builder()
                .setLayout(layout(response,small)).build());
        return new TileBuilders.Tile.Builder().setResourcesVersion(VERSION)
                .setTileTimeline(timeline.build()).build();
    }

    private Layout layout(Protocol response, boolean small) {
        ActionBuilders.AndroidActivity screen = new ActionBuilders.AndroidActivity.Builder()
                .setPackageName(getPackageName()).setClassName(WatchActivity.class.getName()).build();
        ActionBuilders.LaunchAction open = new ActionBuilders.LaunchAction.Builder()
                .setAndroidActivity(screen).build();
        int accent = response.poweredState() ? Screen.MINT : 0xffffcb88;
        int font = small ? 12 : 14;
        Row actions = new Row.Builder()
                .addContent(button("refresh","Обновить", small?73:84, font,
                        new ActionBuilders.LoadAction.Builder().build(),false))
                .addContent(new Spacer.Builder().setWidth(dp(5)).build())
                .addContent(button("control","Пульт",small?54:64,font,open,true)).build();
        Column column = new Column.Builder().setHorizontalAlignment(HORIZONTAL_ALIGN_CENTER)
                .addContent(text("FireLamp",14,Screen.SOFT))
                .addContent(new Spacer.Builder().setHeight(dp(4)).build())
                .addContent(text(response.label(),small?17:20,accent))
                .addContent(new Spacer.Builder().setHeight(dp(9)).build())
                .addContent(actions).build();
        Box centered = new Box.Builder().setWidth(expand()).setHeight(expand())
                .setHorizontalAlignment(HORIZONTAL_ALIGN_CENTER).setVerticalAlignment(VERTICAL_ALIGN_CENTER)
                .addContent(column).build();
        return new Layout.Builder().setRoot(centered).build();
    }

    private static Text text(String label, int size, int color) {
        FontStyle font = new FontStyle.Builder().setSize(sp(size))
                .setColor(argb(color)).setWeight(FONT_WEIGHT_MEDIUM).build();
        return new Text.Builder().setText(label).setFontStyle(font).setMaxLines(1).build();
    }

    private static Box button(String key,String title,int width,int size,ActionBuilders.Action action,
                              boolean primary) {
        ModifiersBuilders.Clickable click = new ModifiersBuilders.Clickable.Builder()
                .setId(key).setOnClick(action).build();
        ModifiersBuilders.Background bg = new ModifiersBuilders.Background.Builder()
                .setColor(argb(primary?Screen.MINT:Screen.PANEL))
                .setCorner(new ModifiersBuilders.Corner.Builder().setRadius(dp(24)).build()).build();
        ModifiersBuilders.Modifiers modifiers = new ModifiersBuilders.Modifiers.Builder()
                .setBackground(bg).setClickable(click)
                .setSemantics(new ModifiersBuilders.Semantics.Builder().setContentDescription(title).build())
                .build();
        return new Box.Builder().setWidth(dp(width)).setHeight(dp(48))
                .setHorizontalAlignment(HORIZONTAL_ALIGN_CENTER).setVerticalAlignment(VERTICAL_ALIGN_CENTER)
                .setModifiers(modifiers).addContent(text(title,size,primary?0xff0a2826:Screen.INK)).build();
    }
}
