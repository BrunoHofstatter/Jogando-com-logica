// @vitest-environment jsdom
import { act, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONFIGURATIONS, homeRotation } from "./class3Lesson";
import type { RotationCue } from "./rotationCue";
import { useFaceMotion } from "./useFaceMotion";

let container: HTMLDivElement, root: Root;
let frames: Map<number, FrameRequestCallback>, frameId: number;
beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    frames = new Map(); frameId = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(() => {
    act(() => root.unmount()); container.remove(); vi.unstubAllGlobals();
});
function tick(now: number) {
    act(() => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(now)); });
}

const config = CONFIGURATIONS[1];
let motion: ReturnType<typeof useFaceMotion>;
interface ProbeProps { configuration?: typeof config; reducedMotion?: boolean; cue?: RotationCue }
function Probe({ configuration = config, reducedMotion = false, cue = "horizontal" }: ProbeProps) {
    motion = useFaceMotion(configuration, reducedMotion, cue, 0);
    return null;
}

it("skips renders while the drag cue is paused and still animates each pass", () => {
    let commits = 0;
    act(() => root.render(<Profiler id="motion" onRender={() => { commits++; }}><Probe /></Profiler>));
    expect(motion.mode).toBe("demo");
    tick(16); // First frame applies the starting pose.
    expect(motion.rotation).toEqual(homeRotation(config));
    const settled = commits;
    for (let time = 66; time <= 916; time += 50) tick(time); // Still inside the 1 s delay before the first pass.
    expect(commits).toBe(settled);

    for (let time = 966; time <= 2466; time += 50) tick(time); // Fades in, then the cube turns.
    expect(commits).toBeGreaterThan(settled);
    expect(motion.cueFrame.opacity).toBe(1);
    expect(motion.rotation!.y).toBeLessThan(homeRotation(config).y);

    for (let time = 2516; time <= 5466; time += 50) tick(time); // Pass 1 returns and fades out.
    const afterPass = commits;
    for (let time = 5516; time <= 9766; time += 50) tick(time); // The 4.5 s gap between passes.
    expect(commits).toBe(afterPass);

    for (let time = 9816; time <= 11316; time += 50) tick(time); // Pass 2 turns the cube again.
    expect(motion.rotation!.y).toBeLessThan(homeRotation(config).y);
    for (let time = 11366; time <= 14316; time += 50) tick(time); // The cue ends.
    expect(motion.mode).toBe("idle");
    expect(motion.rotation).toBeNull();
    expect(frames.size).toBe(0);
});

/** Plays the whole vertical cue, returning the tilt shown on every frame. */
function playVerticalCue(reducedMotion: boolean) {
    act(() => root.render(<Probe key={String(reducedMotion)} configuration={CONFIGURATIONS[3]} reducedMotion={reducedMotion} cue="vertical" />));
    const tilts: number[] = [];
    for (let time = 16; motion.mode === "demo" && time < 40000; time += 50) {
        tick(time);
        if (motion.rotation) tilts.push(motion.rotation.x);
    }
    expect(motion.mode).toBe("idle");
    return tilts;
}
const fastestStep = (tilts: number[]) => Math.max(...tilts.slice(1).map((tilt, index) => Math.abs(tilt - tilts[index])));

it("tilts the bottom face into view under reduced motion, only more slowly", () => {
    const normal = playVerticalCue(false);
    const reduced = playVerticalCue(true);
    // The bottom faces the viewer only at a positive tilt; the cube starts below that.
    expect(homeRotation(CONFIGURATIONS[3]).x).toBeLessThan(0);
    expect(Math.max(...normal)).toBe(18);
    expect(Math.max(...reduced)).toBe(18);
    expect(fastestStep(reduced)).toBeLessThan(fastestStep(normal) * 0.7);
    expect(reduced.length).toBeGreaterThan(normal.length);
});
