package ru.firelamp.remote;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;

/** Serves only individual, short-lived JSON files with a temporary read grant. */
public final class StudioShare extends ContentProvider {
    private static final String AUTHORITY="ru.firelamp.remote.studio";
    private static final long LIFETIME=15*60*1000L;
    private static File directory(Context context){return new File(context.getCacheDir(),"studio-out");}
    private static boolean current(File f){
        long age=System.currentTimeMillis()-f.lastModified();
        return f.isFile()&&age>=0&&age<LIFETIME&&f.length()<=StudioPayload.LIMIT;
    }
    static synchronized Uri create(Context context,StudioPayload payload)throws IOException{
        if(payload.json==null)throw new IOException();
        File dir=directory(context);
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException();
        File[] files=dir.listFiles();
        if(files==null)throw new IOException();
        int fresh=0;
        for(File f:files){if(current(f))fresh++;else f.delete();}
        if(fresh>=32)throw new IOException();
        String key=UUID.randomUUID().toString();
        File file=new File(dir,key);
        if(!file.createNewFile())throw new IOException();
        try(FileOutputStream out=new FileOutputStream(file)){out.write(payload.bytes);}
        catch(IOException e){file.delete();throw e;}
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(file::delete,LIFETIME);
        return new Uri.Builder().scheme("content").authority(AUTHORITY)
                .appendPath(key).appendPath(payload.name).build();
    }
    private File resolve(Uri uri){
        List<String> segments=uri.getPathSegments();
        if(!"content".equals(uri.getScheme())||!AUTHORITY.equals(uri.getAuthority())||segments.size()!=2||
           uri.getEncodedQuery()!=null||uri.getEncodedFragment()!=null||
           !segments.get(0).matches("[a-f0-9-]{36}")||!StudioPayload.validName(segments.get(1))||
           !segments.get(1).endsWith(".json"))return null;
        File f=new File(directory(getContext()),segments.get(0));
        return current(f)?f:null;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return resolve(uri)==null?null:"application/json";}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        File f=resolve(uri);
        if(f==null||!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] projection,String where,String[] args,String order){
        File f=resolve(uri);
        if(f==null)return null;
        String[] fields=projection!=null?projection:new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor result=new MatrixCursor(fields);
        MatrixCursor.RowBuilder row=result.newRow();
        for(String key:fields){
            if(OpenableColumns.DISPLAY_NAME.equals(key))row.add(uri.getLastPathSegment());
            else if(OpenableColumns.SIZE.equals(key))row.add(f.length());
            else row.add(null);
        }
        return result;
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues values,String where,String[] args){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String where,String[] args){throw new UnsupportedOperationException();}
}
