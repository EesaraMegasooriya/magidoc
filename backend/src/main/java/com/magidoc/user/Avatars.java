package com.magidoc.user;

import java.security.SecureRandom;
import java.util.regex.Pattern;

/**
 * Illustrated profile pictures are stored as a short code, "v1:" followed by a seed; the web app draws the
 * picture from it (frontend/src/lib/avatars.ts). Version "v1" keeps old codes drawing the same if the art evolves.
 */
public final class Avatars {

    public static final String PATTERN = "^v1:[a-z0-9]{6,16}$";
    private static final Pattern VALID = Pattern.compile(PATTERN);
    private static final String CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private Avatars() {
    }

    public static String random() {
        StringBuilder sb = new StringBuilder("v1:");
        for (int i = 0; i < 10; i++) sb.append(CHARS.charAt(RANDOM.nextInt(CHARS.length())));
        return sb.toString();
    }

    public static boolean isValid(String code) {
        return code != null && VALID.matcher(code).matches();
    }
}
