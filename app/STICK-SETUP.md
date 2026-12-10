# Colour stick: a pointer for an ordinary webcam

The low-cost wall needs no IR camera and no IR pen. A child holds a stick whose tip
the ordinary webcam can pick out, points it at the projected picture, and holds it
still for a moment to tap (the same 0.7 s hold as Hand mode).

## Tips to try

| Tip                                 | Preset                  | Notes                                                                                             |
| ----------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------- |
| Fluorescent green foam ball or tape | `green` (default)       | Best first choice: rare in classrooms and far from skin colour.                                   |
| Neon pink foam ball                 | `pink`                  | Good too; keep it away from red or magenta clothes.                                               |
| Blue, red, yellow                   | `blue`, `red`, `yellow` | Red sits close to skin and lips, so use it last.                                                  |
| Small LED (any colour)              | `led`                   | Looks for the one very bright spot. Tick **Dim the camera** in the panel if the camera allows it. |

A tip about 3 to 4 cm across is seen from 3 m with a 640 × 480 webcam.

## Turning it on

1. Open the wall once with `?input=stick` (also `?input=colortip`, or `?input=led` for an LED tip).
   `&tip=pink` (or `green`, `blue`, `red`, `yellow`, `led`) picks the preset. The choice is remembered.
   Wall settings also has a **Colour stick** button.
2. Calibrate: touch the tip to each of the nine dots and hold it still for 2 seconds. The stick has
   its own calibration, so switching back to the IR pen or Hand keeps theirs.
3. Press **Shift + D** (or open with `&tipdebug=1`) for the live camera preview and tuning panel:
   - **Click the tip in the preview** to teach the wall its exact colour under that room's light.
   - **What it sees** shows the matching colour in white (grey = still colour that is ignored).
   - Sliders: colour, colour range, strength, brightness, smallest tip, and after how many seconds a
     colour that does not move (a poster, a still picture) is ignored.
   - **Next camera** (or Shift + C) if the laptop has more than one camera.

## What the camera sees besides the stick

The webcam also sees the projected picture. A projected patch of the tip's colour bigger than the
tip is skipped, and a colour that does not move for 5 seconds is ignored until it moves, but a small
moving object in the tip's colour on screen can still be taken for the tip. Pick the tip colour the
activities use least (green for most primary activities is fine because grass is large and still;
otherwise try pink), and use **What it sees** to check.
