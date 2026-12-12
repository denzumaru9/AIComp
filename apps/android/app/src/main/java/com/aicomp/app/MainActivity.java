package com.aicomp.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;

import java.util.List;

public class MainActivity extends Activity {
    private static final int BACKGROUND = Color.rgb(11, 16, 32);
    private static final int SURFACE = Color.rgb(20, 28, 48);
    private static final int BORDER = Color.rgb(40, 52, 77);
    private static final int TEXT = Color.rgb(238, 242, 255);
    private static final int MUTED = Color.rgb(153, 166, 192);
    private static final int ACCENT = Color.rgb(59, 130, 246);
    private static final int GREEN = Color.rgb(52, 211, 153);

    private TextView connectionLabel;
    private TextView chatTab;
    private TextView agentsTab;
    private LinearLayout chatScreen;
    private LinearLayout agentsScreen;
    private LinearLayout messageList;
    private LinearLayout agentList;
    private ScrollView messageScroll;
    private Spinner agentSelector;
    private EditText messageInput;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(true);
        }
        getWindow().setStatusBarColor(BACKGROUND);
        getWindow().setNavigationBarColor(BACKGROUND);
        buildScreen();
        connectionLabel.setText("●  UI preview");
        connectionLabel.setTextColor(ACCENT);
    }

    private void buildScreen() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BACKGROUND);

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(18), dp(12), dp(12), dp(12));
        TextView brand = text("AIComp", 22, TEXT);
        brand.setTypeface(null, Typeface.BOLD);
        header.addView(brand, new LinearLayout.LayoutParams(0, dp(42), 1));

        connectionLabel = text("●  Belum terhubung", 12, MUTED);
        header.addView(connectionLabel);
        Button settings = button("⚙", SURFACE, TEXT);
        settings.setContentDescription("Informasi preview");
        settings.setOnClickListener(view -> showPreviewInfo());
        LinearLayout.LayoutParams settingsParams = new LinearLayout.LayoutParams(dp(42), dp(42));
        settingsParams.leftMargin = dp(8);
        header.addView(settings, settingsParams);
        root.addView(header);

        LinearLayout tabs = new LinearLayout(this);
        tabs.setPadding(dp(12), 0, dp(12), dp(8));
        chatTab = tab("Obrolan");
        agentsTab = tab("Tim AI");
        tabs.addView(chatTab, new LinearLayout.LayoutParams(0, dp(42), 1));
        LinearLayout.LayoutParams agentsTabParams = new LinearLayout.LayoutParams(0, dp(42), 1);
        agentsTabParams.leftMargin = dp(8);
        tabs.addView(agentsTab, agentsTabParams);
        chatTab.setOnClickListener(view -> showTab(true));
        agentsTab.setOnClickListener(view -> showTab(false));
        root.addView(tabs);

        chatScreen = buildChatScreen();
        agentsScreen = buildAgentsScreen();
        root.addView(chatScreen, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        root.addView(agentsScreen, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        showTab(true);
    }

    private LinearLayout buildChatScreen() {
        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setPadding(dp(14), 0, dp(14), dp(12));

        LinearLayout summary = card();
        summary.setGravity(Gravity.CENTER_VERTICAL);
        summary.addView(text("✦", 22, ACCENT));
        LinearLayout summaryCopy = new LinearLayout(this);
        summaryCopy.setOrientation(LinearLayout.VERTICAL);
        summaryCopy.setPadding(dp(10), 0, 0, 0);
        TextView heading = text("AI Office", 15, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        summaryCopy.addView(heading);
        summaryCopy.addView(text(
                AgentDirectory.all().size() + " spesialis AIComp", 12, MUTED));
        summary.addView(summaryCopy);
        screen.addView(summary, spacedParams(-1, -2, 0, 0, 8));

        agentSelector = new Spinner(this);
        List<String> labels = new java.util.ArrayList<>();
        for (AgentDirectory.Agent agent : AgentDirectory.all()) {
            labels.add(agent.icon + "  " + agent.name);
        }
        ArrayAdapter<String> adapter = new ArrayAdapter<>(
                this, android.R.layout.simple_spinner_item, labels);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        agentSelector.setAdapter(adapter);
        agentSelector.setSelection(0);
        agentSelector.setPadding(dp(8), 0, dp(8), 0);
        agentSelector.setBackground(background(SURFACE, 12, BORDER));
        screen.addView(agentSelector, spacedParams(-1, dp(48), 0, 0, 8));

        messageScroll = new ScrollView(this);
        messageScroll.setFillViewport(true);
        messageList = new LinearLayout(this);
        messageList.setOrientation(LinearLayout.VERTICAL);
        messageList.setPadding(dp(2), dp(8), dp(2), dp(8));
        TextView welcome = text(
                "Percakapan akan tampil di sini setelah integrasi server online diaktifkan.",
                14, MUTED);
        welcome.setGravity(Gravity.CENTER);
        welcome.setPadding(dp(18), dp(24), dp(18), dp(24));
        messageList.addView(welcome);
        messageScroll.addView(messageList);
        screen.addView(messageScroll, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout composer = new LinearLayout(this);
        composer.setGravity(Gravity.CENTER_VERTICAL);
        composer.setPadding(dp(6), dp(4), dp(6), dp(4));
        composer.setBackground(background(SURFACE, 16, BORDER));
        messageInput = new EditText(this);
        messageInput.setTextColor(TEXT);
        messageInput.setHintTextColor(MUTED);
        messageInput.setHint("Tulis pesan...");
        messageInput.setTextSize(15);
        messageInput.setMaxLines(4);
        messageInput.setFilters(new InputFilter[]{new InputFilter.LengthFilter(10000)});
        messageInput.setBackgroundColor(Color.TRANSPARENT);
        messageInput.setPadding(dp(10), dp(10), dp(6), dp(10));
        messageInput.setInputType(android.text.InputType.TYPE_CLASS_TEXT
                | android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        messageInput.setEnabled(false);
        messageInput.setHint("Chat aktif setelah server online terhubung");
        messageInput.setAlpha(0.65f);
        composer.addView(messageInput, new LinearLayout.LayoutParams(0, -2, 1));
        Button send = button("Kirim", ACCENT, Color.WHITE);
        send.setEnabled(false);
        send.setAlpha(0.6f);
        LinearLayout.LayoutParams sendParams = new LinearLayout.LayoutParams(-2, dp(44));
        sendParams.leftMargin = dp(4);
        composer.addView(send, sendParams);
        screen.addView(composer, spacedParams(-1, -2, 0, 8, 0));
        return screen;
    }

    private LinearLayout buildAgentsScreen() {
        LinearLayout screen = new LinearLayout(this);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setPadding(dp(14), 0, dp(14), dp(12));
        TextView heading = text("Tim AIComp", 18, TEXT);
        heading.setTypeface(null, Typeface.BOLD);
        heading.setPadding(dp(4), dp(4), 0, dp(10));
        screen.addView(heading);
        screen.addView(text("Status live tampil setelah terhubung ke orchestrator.", 12, MUTED),
                spacedParams(-1, -2, 4, 0, 10));

        ScrollView scroll = new ScrollView(this);
        agentList = new LinearLayout(this);
        agentList.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(agentList);
        screen.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        renderAgents();
        return screen;
    }

    private void showTab(boolean showChat) {
        chatScreen.setVisibility(showChat ? View.VISIBLE : View.GONE);
        agentsScreen.setVisibility(showChat ? View.GONE : View.VISIBLE);
        chatTab.setBackground(background(showChat ? ACCENT : SURFACE, 12, BORDER));
        agentsTab.setBackground(background(showChat ? SURFACE : ACCENT, 12, BORDER));
        chatTab.setTextColor(showChat ? Color.WHITE : MUTED);
        agentsTab.setTextColor(showChat ? MUTED : Color.WHITE);
    }

    private void renderAgents() {
        if (agentList == null) {
            return;
        }
        agentList.removeAllViews();
        for (AgentDirectory.Agent agent : AgentDirectory.all()) {
            String status = "MENUNGGU SERVER";
            LinearLayout row = card();
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.addView(text(agent.icon, 23, TEXT));
            LinearLayout description = new LinearLayout(this);
            description.setOrientation(LinearLayout.VERTICAL);
            description.setPadding(dp(12), 0, dp(8), 0);
            TextView name = text(agent.name, 14, TEXT);
            name.setTypeface(null, Typeface.BOLD);
            description.addView(name);
            description.addView(text(agent.role, 12, MUTED));
            row.addView(description, new LinearLayout.LayoutParams(0, -2, 1));
            TextView badge = text(status, 10, statusColor(status));
            badge.setTypeface(null, Typeface.BOLD);
            row.addView(badge);
            agentList.addView(row, spacedParams(-1, -2, 0, 0, 7));
        }
        if (agentsTab != null) {
            agentsTab.setText("Tim AI · " + AgentDirectory.all().size());
        }
    }

    private void showPreviewInfo() {
        new AlertDialog.Builder(this)
                .setTitle("Preview antarmuka")
                .setMessage("Ini hanya preview UI native. Chat dan status agen membutuhkan dashboard online serta orchestrator yang dapat dijangkau; integrasi server belum diaktifkan.")
                .setPositiveButton("Mengerti", null)
                .show();
    }

    private int statusColor(String status) {
        if ("ERROR".equals(status)) {
            return Color.rgb(248, 113, 113);
        }
        if ("OFFLINE".equals(status) || "IDLE".equals(status)
                || "MENUNGGU SERVER".equals(status)) {
            return MUTED;
        }
        return GREEN;
    }

    private TextView tab(String label) {
        TextView view = text(label, 13, TEXT);
        view.setGravity(Gravity.CENTER);
        return view;
    }

    private TextView text(String value, int size, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }

    private Button button(String label, int color, int textColor) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextSize(13);
        button.setTextColor(textColor);
        button.setAllCaps(false);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setPadding(dp(12), 0, dp(12), 0);
        button.setBackground(background(color, 12, color));
        return button;
    }

    private LinearLayout card() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setPadding(dp(14), dp(12), dp(14), dp(12));
        card.setBackground(background(SURFACE, 14, BORDER));
        return card;
    }

    private GradientDrawable background(int color, int radius, int stroke) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(radius));
        drawable.setStroke(dp(1), stroke);
        return drawable;
    }

    private LinearLayout.LayoutParams spacedParams(
            int width, int height, int left, int top, int bottom) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(width, height);
        params.leftMargin = dp(left);
        params.topMargin = dp(top);
        params.bottomMargin = dp(bottom);
        return params;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
