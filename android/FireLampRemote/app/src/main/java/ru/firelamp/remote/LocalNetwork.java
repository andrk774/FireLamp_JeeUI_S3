package ru.firelamp.remote;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
import java.io.IOException;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.URL;

final class LocalNetwork {
    // Use the route to the literal local IP even when Wi-Fi has no Internet.
    // Never fall back to a mobile data connection or a configured HTTP proxy.
    static HttpURLConnection open(Context context, URL endpoint) throws IOException {
        URL url = LocalHttp.target(endpoint.toExternalForm(),null);
        InetAddress ip = InetAddress.getByName(url.getHost());
        HttpURLConnection connection = (HttpURLConnection) (ip.isLoopbackAddress()
                ? url.openConnection(Proxy.NO_PROXY)
                : select(context,ip).openConnection(url,Proxy.NO_PROXY));
        connection.setInstanceFollowRedirects(false);
        return connection;
    }

    // Called once per video session, before connect() or the first datagram.
    static void bind(Context context, InetAddress ip, DatagramSocket socket) throws IOException {
        if (ip==null || socket==null || socket.isClosed() || socket.isConnected())
            throw new IOException();
        LocalHttp.base("http://" + ip.getHostAddress());
        if (!ip.isLoopbackAddress()) select(context,ip).bindSocket(socket);
    }

    @SuppressWarnings("deprecation")
    private static Network select(Context context, InetAddress ip) throws IOException {
        ConnectivityManager connectivity=context.getSystemService(ConnectivityManager.class);
        if(connectivity==null) throw new IOException();
        Network selected=null;
        int best=-1;
        for(Network network:connectivity.getAllNetworks()){
            NetworkCapabilities caps=connectivity.getNetworkCapabilities(network);
            if(caps==null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) ||
                    (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                     !caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) continue;
            LinkProperties links=connectivity.getLinkProperties(network);
            if(links==null) continue;
            for(RouteInfo route:links.getRoutes()) {
                int prefix=route.getDestination().getPrefixLength();
                if(prefix>best && route.matches(ip)){
                    best=prefix;
                    selected=network;
                }
            }
        }
        if(selected==null) throw new IOException();
        return selected;
    }
}
