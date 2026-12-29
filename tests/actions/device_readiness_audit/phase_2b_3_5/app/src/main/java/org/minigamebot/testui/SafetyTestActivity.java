package org.minigamebot.testui;

import android.app.Activity;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

/**
 * Dedicated, self-contained safety test surface for future read-only observation validation.
 *
 * Safety properties:
 * - Standard native Android Views only; no AndroidX/external dependencies.
 * - No permissions, no network, no account, no persistence, no services, no overlays.
 * - All state is in-memory and resets when the Activity is recreated.
 * - No automatic touch/gesture injection; only records callbacks actually received.
 */
public class SafetyTestActivity extends Activity {

    private TextView tvStatus;
    private Button btnClick;
    private TextView tvClickCount;
    private Button btnLongPress;
    private TextView tvLongCount;
    private View viewPressPad;
    private TextView tvPressStats;
    private View viewGesturePad;
    private TextView tvGestureStats;

    private int clickCount = 0;
    private int longCount = 0;

    private int pressCount = 0;
    private int pressCancelCount = 0;
    private long lastPressDurationMs = 0L;
    private long pressDownTimeMs = -1L;

    private int gestureDownCount = 0;
    private int gestureUpCount = 0;
    private int gestureCancelCount = 0;
    private int multiPointersCount = 0;
    private long gestureDownTimeMs = -1L;
    private int currentSessionMaxPointers = 0;
    private int currentSessionSampleCount = 0;
    private boolean currentSessionMultiCounted = false;
    private long lastGestureDurationMs = 0L;
    private int lastSampleCount = 0;
    private int lastMaxPointers = 0;
    private int lastStartX = 0;
    private int lastStartY = 0;
    private int lastEndX = 0;
    private int lastEndY = 0;

    private String lastEvent = "NONE";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_safety_test);

        tvStatus = (TextView) findViewById(R.id.tvStatus);
        btnClick = (Button) findViewById(R.id.btnClick);
        tvClickCount = (TextView) findViewById(R.id.tvClickCount);
        btnLongPress = (Button) findViewById(R.id.btnLongPress);
        tvLongCount = (TextView) findViewById(R.id.tvLongCount);
        viewPressPad = findViewById(R.id.viewPressPad);
        tvPressStats = (TextView) findViewById(R.id.tvPressStats);
        viewGesturePad = findViewById(R.id.viewGesturePad);
        tvGestureStats = (TextView) findViewById(R.id.tvGestureStats);

        btnClick.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                clickCount += 1;
                lastEvent = "CLICK";
                renderState();
            }
        });

        btnLongPress.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                longCount += 1;
                lastEvent = "LONG_PRESS";
                renderState();
                return true;
            }
        });

        btnLongPress.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                // Short taps must not be counted as long presses.
                lastEvent = "SHORT_TAP_IGNORED";
                renderState();
            }
        });

        viewPressPad.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                int action = event.getActionMasked();
                if (action == MotionEvent.ACTION_DOWN) {
                    pressDownTimeMs = event.getEventTime();
                    lastEvent = "PRESS_DOWN";
                    renderState();
                    return true;
                }
                if (action == MotionEvent.ACTION_UP) {
                    long duration = 0L;
                    if (pressDownTimeMs >= 0L) {
                        duration = Math.max(0L, event.getEventTime() - pressDownTimeMs);
                    }
                    pressDownTimeMs = -1L;
                    pressCount += 1;
                    lastPressDurationMs = duration;
                    lastEvent = "PRESS";
                    renderState();
                    return true;
                }
                if (action == MotionEvent.ACTION_CANCEL) {
                    pressDownTimeMs = -1L;
                    pressCancelCount += 1;
                    lastEvent = "PRESS_CANCEL";
                    renderState();
                    return true;
                }
                return true;
            }
        });

        viewGesturePad.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                int action = event.getActionMasked();
                int pointerCount = event.getPointerCount();

                if (action == MotionEvent.ACTION_DOWN) {
                    gestureDownCount += 1;
                    gestureDownTimeMs = event.getEventTime();
                    currentSessionMaxPointers = pointerCount;
                    currentSessionSampleCount = 0;
                    currentSessionMultiCounted = false;

                    lastGestureDurationMs = 0L;
                    lastSampleCount = 0;
                    lastMaxPointers = pointerCount;
                    lastStartX = Math.round(event.getX(0));
                    lastStartY = Math.round(event.getY(0));
                    lastEndX = lastStartX;
                    lastEndY = lastStartY;
                    lastEvent = "GESTURE_DOWN";
                    renderState();
                    return true;
                }

                if (action == MotionEvent.ACTION_POINTER_DOWN ||
                        action == MotionEvent.ACTION_POINTER_UP) {
                    currentSessionSampleCount += 1;
                    if (pointerCount > currentSessionMaxPointers) {
                        currentSessionMaxPointers = pointerCount;
                    }
                    lastSampleCount = currentSessionSampleCount;
                    lastMaxPointers = currentSessionMaxPointers;
                    updateGestureEnd(event);
                    updateGestureDuration(event);
                    lastEvent = (action == MotionEvent.ACTION_POINTER_DOWN)
                            ? "GESTURE_POINTER_DOWN" : "GESTURE_POINTER_UP";
                    renderState();
                    return true;
                }

                if (action == MotionEvent.ACTION_MOVE) {
                    currentSessionSampleCount += 1;
                    if (pointerCount > currentSessionMaxPointers) {
                        currentSessionMaxPointers = pointerCount;
                    }
                    lastSampleCount = currentSessionSampleCount;
                    lastMaxPointers = currentSessionMaxPointers;
                    updateGestureEnd(event);
                    updateGestureDuration(event);
                    lastEvent = "GESTURE_MOVE";
                    renderState();
                    return true;
                }

                if (action == MotionEvent.ACTION_UP) {
                    gestureUpCount += 1;
                    currentSessionSampleCount += 1;
                    if (pointerCount > currentSessionMaxPointers) {
                        currentSessionMaxPointers = pointerCount;
                    }
                    lastSampleCount = currentSessionSampleCount;
                    lastMaxPointers = currentSessionMaxPointers;
                    updateGestureEnd(event);
                    updateGestureDuration(event);
                    countMultiPointerSessionIfNeeded();
                    gestureDownTimeMs = -1L;
                    lastEvent = "GESTURE_UP";
                    renderState();
                    return true;
                }

                if (action == MotionEvent.ACTION_CANCEL) {
                    gestureCancelCount += 1;
                    currentSessionSampleCount += 1;
                    lastSampleCount = currentSessionSampleCount;
                    lastMaxPointers = currentSessionMaxPointers;
                    updateGestureEnd(event);
                    updateGestureDuration(event);
                    countMultiPointerSessionIfNeeded();
                    gestureDownTimeMs = -1L;
                    lastEvent = "GESTURE_CANCEL";
                    renderState();
                    return true;
                }

                return true;
            }
        });

        renderState();
    }

    private void updateGestureEnd(MotionEvent event) {
        if (event.getPointerCount() > 0) {
            lastEndX = Math.round(event.getX(0));
            lastEndY = Math.round(event.getY(0));
        }
    }

    private void updateGestureDuration(MotionEvent event) {
        if (gestureDownTimeMs >= 0L) {
            lastGestureDurationMs = Math.max(0L, event.getEventTime() - gestureDownTimeMs);
        }
    }

    private void countMultiPointerSessionIfNeeded() {
        if (currentSessionMaxPointers >= 2 && !currentSessionMultiCounted) {
            multiPointersCount += 1;
            currentSessionMultiCounted = true;
        }
    }

    private String pressStatsText() {
        return "PRESS_COUNT=" + pressCount
                + " LAST_PRESS_MS=" + lastPressDurationMs
                + " CANCEL_COUNT=" + pressCancelCount;
    }

    private String gestureStatsText() {
        return "STROKES=" + gestureDownCount
                + " MULTIPTR=" + multiPointersCount
                + " DOWN_COUNT=" + gestureDownCount
                + " UP_COUNT=" + gestureUpCount
                + " GESTURE_CANCEL_COUNT=" + gestureCancelCount
                + " LAST_DURATION_MS=" + lastGestureDurationMs
                + " LAST_SAMPLES=" + lastSampleCount
                + " LAST_MAX_POINTERS=" + lastMaxPointers
                + " LAST_START=" + lastStartX + "," + lastStartY
                + " LAST_END=" + lastEndX + "," + lastEndY;
    }

    private String statusText() {
        return "lastEvent=" + lastEvent
                + " | CLICK_COUNT=" + clickCount
                + " | LONG_COUNT=" + longCount
                + " | PRESS_COUNT=" + pressCount
                + " | PRESS_CANCEL_COUNT=" + pressCancelCount
                + " | GESTURE_CANCEL_COUNT=" + gestureCancelCount
                + " | STROKES=" + gestureDownCount
                + " | MULTIPTR=" + multiPointersCount;
    }

    private void renderState() {
        String clickStr = "CLICK_COUNT=" + clickCount;
        String longStr = "LONG_COUNT=" + longCount;
        String pressStr = pressStatsText();
        String gestureStr = gestureStatsText();
        String statusStr = statusText();

        tvStatus.setText(statusStr);
        tvStatus.setContentDescription("tvStatus " + statusStr);

        btnClick.setText("CLICK TARGET\n" + clickStr);
        btnClick.setContentDescription("btnClick " + clickStr);
        tvClickCount.setText(clickStr);
        tvClickCount.setContentDescription("tvClickCount " + clickStr);

        btnLongPress.setText("LONG PRESS TARGET\n" + longStr);
        btnLongPress.setContentDescription("btnLongPress " + longStr);
        tvLongCount.setText(longStr);
        tvLongCount.setContentDescription("tvLongCount " + longStr);

        viewPressPad.setContentDescription("viewPressPad " + pressStr);
        tvPressStats.setText(pressStr);
        tvPressStats.setContentDescription("tvPressStats " + pressStr);

        viewGesturePad.setContentDescription("viewGesturePad " + gestureStr);
        tvGestureStats.setText(gestureStr);
        tvGestureStats.setContentDescription("tvGestureStats " + gestureStr);
    }
}