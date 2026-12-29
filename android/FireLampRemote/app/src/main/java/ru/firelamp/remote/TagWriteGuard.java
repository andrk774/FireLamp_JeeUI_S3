package ru.firelamp.remote;

/** One NFC reader session. The UI may cancel until a binder thread commits the write. */
final class TagWriteGuard {
    private enum Stage { WAITING, READING, WRITING, CANCELLED }
    private Stage stage=Stage.WAITING;

    synchronized boolean claim(){
        if(stage!=Stage.WAITING)return false;
        stage=Stage.READING;
        return true;
    }
    synchronized boolean beginWrite(){
        if(stage!=Stage.READING)return false;
        stage=Stage.WRITING;
        return true;
    }
    synchronized boolean cancel(){
        if(stage==Stage.WRITING)return false;
        stage=Stage.CANCELLED;
        return true;
    }
}
