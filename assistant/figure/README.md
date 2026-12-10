# The AI guide's stick figure

The seven files here are the guide's animations, stored as StykAnimate
projects (the JSON its editor works with). `assistant/figure.js` draws the figure
from them on the site, so editing a pose here changes the site.

| File | Plays when the guide is |
| --- | --- |
| `idle.json` | waiting |
| `listening.json` | listening to the visitor |
| `thinking.json` | connecting or working out an answer |
| `talking.json` | speaking |
| `pointing.json` | naming a project, whose card lights up on the page |
| `jump.json` | travelling to what it's talking about (played once per trip, not looped) |
| `skid.json` | gliding a short distance, or sliding along as the page scrolls |

`jump.json` is timed in its own frames: crouch by 20%, take-off at 30%, landing
at 80%, standing at the end. The roaming code moves the figure through the air
between take-off and landing, so keep those moments where they are if you
retime it. The hips drop during the crouches so the feet stay on the ground.

The site draws its own style (thin white lines, a face, a mouth that follows the
voice). From these files it reads only the poses, the timing and the segment
lengths, so the colour and line width set in StykAnimate don't matter.

## Editing a loop

1. Open [app.stykanimate.com](https://app.stykanimate.com), choose **Open a file**
   and pick one of these `.json` files.
2. Pose the figure. Keep the first and last keyframes the same so the loop is
   seamless, and keep the ten segments (adding or removing segments breaks the
   face and mouth placement).
3. StykAnimate saves as a compressed `.styk` file, which the site can't read. To
   get JSON back, open the browser console on the StykAnimate tab and run:

   ```js
   copy(JSON.stringify(styk.editor.serialize(), null, 1))
   ```

   then paste over the matching file here. `cd assistant && node --test test/`
   checks every loop still parses and loops cleanly.

The figure is decorative (`aria-hidden`), and visitors who prefer reduced motion
see a still pose.
