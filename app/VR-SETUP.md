# MagicTouch VR on Meta Quest 3S / Quest 3

Chosen device (2026-12-08): **Meta Quest 3S or Quest 3**. Our 3D scenes run in the headset's own
browser through WebXR, so there is no app to install and no store approval.

## Open it

1. Put the headset on the same Wi-Fi as the MagicTouch server (or use the online school address).
2. Open the **Browser** on the headset and go to the **https** address:
   - school server: `https://<server-ip>:8443/vr/` (the server prints this address when it starts;
     the first time, choose _Advanced → Proceed_, because the school server uses its own certificate);
   - online: `https://<your school address>/vr/`.
     VR needs https. The plain http address shows the previews but cannot start VR.
3. On a school MagicTouch hosts online, sign in first at `/wall/` (like the wall, VR never
   opens without a login), then open `/vr/` again.
4. Pick a scene, then press **View in VR** and allow VR when the headset asks.

## In VR

- Pull the **trigger** (or pinch, with hands) and move your hand to turn the object.
- **Thumbstick** left and right turns it, up and down makes it bigger or smaller.
- **Press the thumbstick** to bring it back in front of you.
- **A / B** (or X / Y) change the scene's value: heart rate, element, molecule, cell stage, orbit speed.
- Solar system: point at a planet and pull the trigger to meet it (its name, facts and voice).
- Press the **Meta button** to leave VR.

## Classroom rules

- **Class 8 and above (13+)**, the maker's rule for standard use. No VR for younger classes.
- A teacher watches. Students sit or stand in a clear space, take regular breaks, and stop at once if
  they feel dizzy, sick, or have blurred vision or a headache.
- Wipe the face cover between students.
- No student accounts and no student data: the headset is the school's, signed in once by the school.

## For developers

- Scenes are data: `public/vr/scenes.json` (a `kit` from `shared/scene3d.js`, or a `space` build from
  `engine/js/space/space.js`, plus an optional `step` the A / B buttons move).
- The VR room, controls, labels and panel are one shared layer: `public/shared/vr.js` (`MagicVR`).
  Every chapter that shows a `scene3d` also gets a **View in VR** button on the headset (it never
  appears on the wall, which cannot start VR).
- Test without a headset: Meta's Immersive Web Emulation Runtime (`iwer`, MIT) in Playwright, as a
  dev tool only (it is not shipped).
