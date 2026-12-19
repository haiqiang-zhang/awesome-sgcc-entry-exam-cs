package io.github.haiqiangzhang.sgccpractice;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

/** Keep the caption clear of the navigation area in landscape and split screen. */
public final class LaunchLayout extends FrameLayout {
    private View picture;
    private View caption;
    private int fullHeight;

    public LaunchLayout(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override protected void onFinishInflate() {
        super.onFinishInflate();
        picture = findViewById(R.id.launch_picture);
        caption = findViewById(R.id.launch_status);
        fullHeight = picture.getLayoutParams().height;
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        // Redistribute the same space before the first frame, including on rotation.
        int height = Math.min(fullHeight, Math.max(fullHeight / 2, MeasureSpec.getSize(heightSpec) / 4));
        if (picture.getLayoutParams().height != height) {
            picture.getLayoutParams().height = height;
            ((ViewGroup.MarginLayoutParams) caption.getLayoutParams()).bottomMargin = fullHeight - height;
            picture.forceLayout();
            caption.forceLayout();
        }
        super.onMeasure(widthSpec, heightSpec);
    }
}
