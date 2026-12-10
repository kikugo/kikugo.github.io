# The AI guide's stick figure

The five files here are the guide's animation loops, stored as StykAnimate
projects (the JSON its editor works with). `assistant/figure.js` draws the figure
from them on the site, so editing a pose here changes the site.

| File | Plays when the guide is |
| --- | --- |
| `idle.json` | waiting |
| `listening.json` | listening to the visitor |
| `thinking.json` | connecting or working out an answer |
| `talking.json` | speaking |
| `pointing.json` | naming a project, whose card lights up on the page |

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
