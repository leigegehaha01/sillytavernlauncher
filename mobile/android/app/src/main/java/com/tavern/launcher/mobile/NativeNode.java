package com.tavern.launcher.mobile;

public final class NativeNode {
    static {
        System.loadLibrary("node");
        System.loadLibrary("tavern_node");
    }

    private NativeNode() {}

    public static native int startNode(String[] args, String workDir, String logPath);
}
