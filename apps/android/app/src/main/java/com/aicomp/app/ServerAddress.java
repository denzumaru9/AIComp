package com.aicomp.app;

import java.net.URI;
import java.net.URISyntaxException;

public final class ServerAddress {
    private ServerAddress() {}

    public static String normalize(String value) {
        String candidate = value == null ? "" : value.trim();
        if (candidate.isEmpty()) {
            return null;
        }
        if (!candidate.matches("(?i)^https?://.*")) {
            candidate = "https://" + candidate;
        }
        try {
            URI uri = new URI(candidate);
            if (("http".equalsIgnoreCase(uri.getScheme())
                    || "https".equalsIgnoreCase(uri.getScheme()))
                    && uri.getHost() != null
                    && uri.getUserInfo() == null
                    && (uri.getPath() == null || uri.getPath().isEmpty() || "/".equals(uri.getPath()))
                    && uri.getQuery() == null
                    && uri.getFragment() == null) {
                return uri.toString().replaceAll("/+$", "");
            }
        } catch (URISyntaxException ignored) {
            return null;
        }
        return null;
    }
}
