// Trim and Make GIF. A player and a timeline (frames for video, the sound wave for audio)
// with in and out points. Keep a part, cut a part out, or split into clips that can be marked
// deleted, dragged to reorder, and saved as one shifted video or separate files.
// Space plays, I and O set the points, M splits at the playhead, Delete cuts/restores, arrows step.

import { apply, formatTime, group, h, iconEl, keepMediaExt, mediaFor, on, outName, prepared, savesAs, segmented, shell, stageLoading, stem, toggle } from "../tw.js";

const EXACT_OFF_HINT = "Off cuts instantly at the nearest keyframe, without re-encoding.";
const JOIN_HINT = "Joining multiple parts re-encodes for seamless cuts.";

export default async function trim(init) {
	const gif = init.tool === "make_gif";
	const file = init.files[0];
	let nextId = 1;
	const st = {
		mode: "keep",
		start: 0,
		end: 0,
		clips: [],
		splitOut: "merge",
		hideDeleted: false,
		selectedId: null,
		playClipId: null,
		stripUrl: null,
		exact: init.defaults.trim_exact,
		fps: init.defaults.gif_fps,
		width: init.defaults.gif_width,
	};
	const startOut = h("b");
	const endOut = h("b");
	const lenOut = h("b");
	const keptClips = () => st.clips.filter((c) => !c.deleted && c.end - c.start > 0.05);
	const visibleClips = () => (st.hideDeleted ? st.clips.filter((c) => !c.deleted) : st.clips);

	const modeSeg = gif
		? null
		: segmented(
				[
					{ label: "Keep part", value: "keep", icon: "checkmark" },
					{ label: "Cut out", value: "cut", icon: "cut" },
					{ label: "Split", value: "split", icon: "split_vertical" },
				],
				"keep",
				(m) => {
					st.mode = m;
					selectionBox.style.display = m === "split" ? "none" : "";
					splitBox.style.display = m === "split" ? "" : "none";
					updateHint();
					draw();
					name();
					tick();
				},
			);
	const selectionBox = group(
		"Selection",
		h("div", { class: "row", style: { justifyContent: "space-between" } }, h("span", {}, "Start ", startOut), h("span", {}, "End ", endOut)),
		h("div", { class: "hint" }, "Length ", lenOut),
		h("div", { class: "row", style: { marginTop: "8px" } },
			h("button", { class: "btn", type: "button", onclick: () => setIn() }, "Set start ", h("kbd", {}, "I")),
			h("button", { class: "btn", type: "button", onclick: () => setOut() }, "Set end ", h("kbd", {}, "O")),
		),
	);
	const splitOutSeg = segmented(
		[
			{ label: "One video", value: "merge", icon: "merge" },
			{ label: "Separate", value: "separate", icon: "folder" },
		],
		"merge",
		(v) => {
			st.splitOut = v;
			updateHint();
			name();
		},
	);
	const splitSummary = h("span", { class: "hint", style: { margin: 0, flex: "1" } });
	const hideCutInput = h("input", {
		type: "checkbox",
		onchange: (e) => {
			st.hideDeleted = e.target.checked;
			draw();
			tick();
		},
	});
	const hideCutLabel = h("label", { class: "trim-hide-cut", style: { display: "none" } }, hideCutInput, "Hide cut");
	const partsList = h("div", { class: "trim-parts", role: "list" });
	const splitBox = group(
		"Split & arrange",
		h("div", { class: "label", style: { marginBottom: "6px" } }, "Save as"),
		splitOutSeg,
		h("div", { class: "row", style: { marginTop: "10px" } },
			h("button", { class: "btn", type: "button", onclick: () => splitAtPlayhead() }, "Split at playhead ", h("kbd", {}, "M")),
			h("button", { class: "btn subtle", type: "button", onclick: () => resetClips() }, "Clear"),
		),
		h("div", { class: "row", style: { marginTop: "8px", justifyContent: "space-between" } }, splitSummary, hideCutLabel),
		partsList,
	);
	splitBox.style.display = "none";

	const exactToggle = gif ? null : toggle("Exact cuts", st.exact, (v) => (st.exact = v), EXACT_OFF_HINT);
	const exactHint = exactToggle?.querySelector(".hint");

	function updateHint() {
		if (!exactHint) return;
		const joinsMany = st.mode === "cut" || (st.mode === "split" && st.splitOut === "merge" && keptClips().length > 1);
		exactHint.textContent = joinsMany ? JOIN_HINT : EXACT_OFF_HINT;
	}

	const panel = [
		modeSeg ? group("Do", modeSeg) : null,
		selectionBox,
		splitBox,
		gif
			? group(
					"GIF",
					h("div", { class: "label" }, "Frames per second"),
					segmented([10, 12, 15, 20, 25].map((v) => ({ label: String(v), value: v })), st.fps, (v) => (st.fps = v)),
					h("div", { class: "label", style: { marginTop: "10px" } }, "Width"),
					segmented([320, 480, 640, 800, 1080].map((v) => ({ label: String(v), value: v })), st.width, (v) => (st.width = v)),
					h("div", { class: "hint" }, "Shorter clips and smaller widths make lighter GIFs."),
				)
			: group(null, exactToggle),
	];
	const ui = shell({
		title: gif ? "Make GIF" : "Trim",
		lead: "Drag the handles on the timeline, or play and press I and O.",
		panel,
		primary: gif ? "Make GIF" : "Save",
		onSave: async () => {
			const s = { start: st.start, end: st.end };
			if (gif) return apply({ do: "make_gif", span: s, fps: st.fps, width: st.width });
			let keep;
			let separate = false;
			if (st.mode === "keep") keep = [s];
			else if (st.mode === "cut") keep = [{ start: 0, end: st.start }, { start: st.end, end: dur }].filter((p) => p.end - p.start > 0.05);
			else {
				const kept = keptClips();
				if (!kept.length) throw new Error("Nothing would be left");
				separate = st.splitOut === "separate";
				if (separate && st.clips.length < 2) throw new Error("Add at least one split point");
				keep = kept.map(({ start, end }) => ({ start, end }));
			}
			if (!keep.length) throw new Error("Nothing would be left");
			apply({ do: "trim", keep, separate, exact: st.exact });
		},
	});
	stageLoading(ui.stage, "Getting the timeline ready");
	const [info] = await prepared();
	if (info.error) throw new Error(info.error);
	const dur = info.duration || 0;
	st.end = dur;
	st.clips = [{ id: nextId++, start: 0, end: dur, deleted: false }];
	st.selectedId = st.clips[0].id;
	st.playClipId = st.clips[0].id;
	const video = !!info.hasVideo;
	const ext = keepMediaExt(file.ext, video);
	function name() {
		if (gif) return ui.setOut(savesAs(`${stem(file.name)}.gif`));
		if (st.mode === "split") {
			const kept = keptClips();
			if (st.splitOut === "separate" && kept.length > 1) return ui.setOut(`Saves ${kept.length} parts in a folder named <b>${stem(file.name)} parts</b>`);
			return ui.setOut(savesAs(outName(file, "trimmed", ext)));
		}
		ui.setOut(savesAs(outName(file, "trimmed", ext)));
	}
	name();

	const player = video ? mediaFor(info, { preload: "auto", style: { maxWidth: "100%", maxHeight: "100%", borderRadius: "var(--radius-s)", background: "#000" } }) : mediaFor(info, { preload: "auto" });
	const playBtn = h("button", { class: "btn icon", type: "button", "aria-label": "Play", onclick: () => toggleplay() }, iconEl("play"));
	const now = h("span", { style: { fontVariantNumeric: "tabular-nums", minWidth: "120px" } });
	const ruler = h("div", { class: "trim-ruler", style: { display: "none" } });
	const track = h("div", { style: { position: "relative", height: video ? "76px" : "96px", overflow: "hidden", background: "var(--surface)", cursor: "pointer", touchAction: "none" } });
	const baseStrip = h("div", { style: { position: "absolute", inset: "0", backgroundSize: "100% 100%", opacity: "0.9", pointerEvents: "none" } });
	const wave = h("canvas", { style: { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" } });
	const clipsLane = h("div", { class: "trim-clips", style: { display: "none" } });
	// the frame strip and the sound wave usually arrive after the window shows; the track pulses
	// until then
	const waiting = h("div", { class: "timeline-wait" });
	let due = info.timeline ? (video ? 1 : 0) + (info.hasAudio ? 1 : 0) : 0;
	if (due) track.append(waiting);
	const arrived = () => --due <= 0 && waiting.remove();
	const showStrip = (url) => {
		st.stripUrl = url;
		baseStrip.style.backgroundImage = `url("${url}")`;
		if (!baseStrip.isConnected) track.prepend(baseStrip);
		if (st.mode === "split") renderClips();
	};
	const showWave = (values) => {
		info.wave = values;
		if (!wave.isConnected) track.insertBefore(wave, shadeL);
		paintWave();
		if (st.mode === "split") paintClipWaves();
	};
	on("filmstrip", (m) => {
		if (m.index !== info.index) return;
		if (m.url) showStrip(m.url);
		arrived();
	});
	on("wave", (m) => {
		if (m.index !== info.index) return;
		if (m.wave) showWave(m.wave);
		arrived();
	});
	const shadeL = h("div", { style: { position: "absolute", top: "0", bottom: "0", left: "0", background: "rgba(0,0,0,.55)" } });
	const shadeR = h("div", { style: { position: "absolute", top: "0", bottom: "0", right: "0", background: "rgba(0,0,0,.55)" } });
	const sel = h("div", { style: { position: "absolute", top: "0", bottom: "0", border: "2px solid var(--accent)", borderRadius: "var(--radius-s)", boxSizing: "border-box" } });
	const grip = (side) =>
		h("div", {
			"data-grip": side,
			style: { position: "absolute", top: "0", bottom: "0", width: "14px", [side === "in" ? "left" : "right"]: "-8px", background: "var(--accent)", borderRadius: "4px", cursor: "ew-resize" },
		});
	sel.append(grip("in"), grip("out"));
	const head = h("div", { class: "trim-head", "aria-label": "Playhead" }, h("div", { class: "trim-head-line" }), h("div", { class: "trim-head-cap" }));
	const marks = h("div", { style: { position: "absolute", inset: "0", pointerEvents: "none" } });
	track.append(shadeL, shadeR, sel, marks, clipsLane);
	// a page given its timeline up front, like the website's demo
	if (info.filmstrip) showStrip(info.filmstrip);
	if (info.wave) track.insertBefore(wave, shadeL);
	const shellTrack = h("div", { class: "trim-shell" }, ruler, track, head);
	const hintEl = h("span", { class: "hint", style: { margin: 0 } }, gif ? "Space plays, arrows step" : "Space plays, M splits, Del cuts/restores, drag parts to reorder");
	const controls = h("div", { class: "row", style: { width: "100%" } }, playBtn, now, h("div", { style: { flex: "1" } }), hintEl);
	const visual = video ? player : h("div", { class: "loading" }, iconEl("music_note_2", 48), h("div", {}, file.name), player);
	ui.stage.style.placeItems = "stretch";
	ui.stage.replaceChildren(
		h("div", { style: { display: "grid", gridTemplateRows: "1fr auto auto", gap: "12px", padding: "16px", height: "100%", minHeight: "0" } },
			h("div", { style: { display: "grid", placeItems: "center", minHeight: "0", overflow: "hidden" } }, visual),
			controls,
			shellTrack,
		),
	);

	function drawWaveBars(canvas, wValues, startFrac, endFrac) {
		const r = canvas.getBoundingClientRect();
		if (r.width < 2 || r.height < 2) return;
		const dpr = devicePixelRatio || 1;
		canvas.width = Math.max(1, Math.round(r.width * dpr));
		canvas.height = Math.max(1, Math.round(r.height * dpr));
		const ctx = canvas.getContext("2d");
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent");
		ctx.globalAlpha = video ? 0.55 : 0.9;
		const total = wValues.length;
		if (!total) return;
		const i0 = Math.max(0, Math.floor(startFrac * total));
		const i1 = Math.min(total, Math.max(i0 + 1, Math.ceil(endFrac * total)));
		const n = i1 - i0;
		const mid = canvas.height / 2;
		const band = video ? canvas.height * 0.35 : canvas.height * 0.46;
		for (let i = 0; i < n; i++) {
			const x = (i / n) * canvas.width;
			const v = Math.max(0.02, wValues[i0 + i]) * band;
			ctx.fillRect(x, video ? canvas.height - v * 2 : mid - v, Math.max(1, canvas.width / n - 0.5), v * 2);
		}
	}

	function paintWave() {
		if (!info.wave || st.mode === "split") return;
		drawWaveBars(wave, info.wave, 0, 1);
	}

	function paintClipWaves() {
		if (!info.wave || st.mode !== "split" || !dur) return;
		for (const el of clipsLane.querySelectorAll(".trim-clip")) {
			const c = st.clips.find((x) => String(x.id) === el.dataset.id);
			const cv = el.querySelector(".trim-clip-wave");
			if (c && cv) drawWaveBars(cv, info.wave, c.start / dur, c.end / dur);
		}
	}

	function getActiveClip(t = player.currentTime) {
		if (st.playClipId != null) {
			const cur = st.clips.find((c) => c.id === st.playClipId);
			if (cur && t >= cur.start - 0.08 && t <= cur.end + 0.08) return cur;
		}
		const hits = st.clips.filter((c) => t >= c.start && t <= c.end);
		if (hits.length === 1) return hits[0];
		if (hits.length > 1) return hits.find((c) => c.id === st.selectedId) || hits[0];
		return st.clips[0] || null;
	}

	function getDeleteTarget() {
		if (st.selectedId != null) {
			const selClip = st.clips.find((c) => c.id === st.selectedId);
			if (selClip) return selClip;
		}
		const t = player.currentTime;
		// when sitting right on a clip boundary, prefer the clip ending at the playhead
		const ending = st.clips.find((c) => Math.abs(t - c.end) < 0.08);
		return ending || getActiveClip(t);
	}

	function nextKeptAfter(clipId) {
		const idx = st.clips.findIndex((c) => c.id === clipId);
		if (idx < 0) return null;
		for (let i = idx + 1; i < st.clips.length; i++) {
			if (!st.clips[i].deleted && st.clips[i].end - st.clips[i].start > 0.05) return st.clips[i];
		}
		return null;
	}

	function shiftedOffsetOf(clipId) {
		let sum = 0;
		for (const c of st.clips) {
			if (c.id === clipId) return sum;
			if (!c.deleted) sum += c.end - c.start;
		}
		return sum;
	}

	function totalKeptDuration() {
		return st.clips.reduce((s, c) => s + (c.deleted ? 0 : c.end - c.start), 0);
	}

	function highlightActive() {
		for (const el of clipsLane.querySelectorAll(".trim-clip")) el.classList.toggle("selected", Number(el.dataset.id) === st.selectedId);
		for (const el of partsList.querySelectorAll(".trim-part")) el.classList.toggle("selected", Number(el.dataset.id) === st.selectedId);
	}

	function renderRuler() {
		const total = totalKeptDuration();
		const vis = visibleClips();
		if (st.mode !== "split" || !vis.length) {
			ruler.replaceChildren();
			return;
		}
		const width = track.getBoundingClientRect().width || 600;
		const maxTicks = Math.max(2, Math.floor(width / 80));
		const stepBase = total / maxTicks;
		const nice = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
		const step = nice.find((n) => n >= stepBase) || Math.ceil(stepBase / 60) * 60;
		const ticks = [];
		const clipEls = [...clipsLane.querySelectorAll(".trim-clip")];
		const xForShifted = (ts) => {
			let acc = 0;
			for (let i = 0; i < vis.length; i++) {
				const c = vis[i];
				if (c.deleted) continue;
				const len = c.end - c.start;
				if (ts <= acc + len + 1e-6) {
					const el = clipEls[i];
					if (!el) return null;
					const frac = len > 0 ? Math.min(1, Math.max(0, (ts - acc) / len)) : 0;
					return el.offsetLeft + frac * el.offsetWidth;
				}
				acc += len;
			}
			return null;
		};
		for (let t = 0; t <= total + 0.01; t += step) {
			const x = xForShifted(t);
			if (x === null) continue;
			if (x > width - 38 && t > 0) continue;
			ticks.push(h("div", { class: "trim-tick", style: { left: `${x}px` } }, formatTime(t)));
		}
		const endLabel = formatTime(total);
		if (total > 0) ticks.push(h("div", { style: { position: "absolute", right: "6px", top: "0", bottom: "0", font: "500 10px/22px var(--font)", fontVariantNumeric: "tabular-nums", color: "var(--text-2)", pointerEvents: "none" } }, endLabel));
		ruler.replaceChildren(...ticks);
	}

	function renderClips(draggingId = null) {
		const vis = visibleClips();
		let orderNum = 0;
		const nums = new Map();
		for (const c of st.clips) {
			if (!c.deleted) nums.set(c.id, ++orderNum);
		}
		const els = vis.map((c) => {
			const len = Math.max(0.05, c.end - c.start);
			const media = h("div", { class: "trim-clip-media" });
			if (st.stripUrl && dur > 0) {
				media.append(
					h("div", {
						class: "trim-clip-strip",
						style: {
							left: `${-(c.start / len) * 100}%`,
							width: `${(dur / len) * 100}%`,
							backgroundImage: `url("${st.stripUrl}")`,
						},
					}),
				);
			}
			if (info.wave && dur > 0) media.append(h("canvas", { class: "trim-clip-wave" }));
			const label = c.deleted ? `Cut · ${formatTime(len)}` : `#${nums.get(c.id)} · ${formatTime(len)}`;
			const act = h(
				"button",
				{
					class: "trim-clip-act",
					type: "button",
					title: c.deleted ? "Restore part (Del)" : "Delete part (Del)",
					"aria-label": c.deleted ? `Restore part` : `Delete part`,
					onpointerdown: (e) => e.stopPropagation(),
					onclick: (e) => {
						e.stopPropagation();
						toggleClipDeleted(c.id);
					},
				},
				iconEl(c.deleted ? "arrow_undo" : "delete", 14),
			);
			const cls = `trim-clip${c.id === st.selectedId ? " selected" : ""}${c.deleted ? " deleted" : ""}${c.id === draggingId ? " dragging" : ""}`;
			return h(
				"div",
				{
					class: cls,
					"data-id": String(c.id),
					style: { flex: `${len} 0 0` },
				},
				media,
				h("div", { class: "trim-clip-badge" }, label),
				act,
			);
		});
		clipsLane.replaceChildren(...els);
		paintClipWaves();
		renderRuler();
	}

	function renderPartsList() {
		const total = st.clips.length;
		const kept = keptClips();
		const hasDeleted = st.clips.some((c) => c.deleted);
		hideCutLabel.style.display = hasDeleted ? "" : "none";
		if (!hasDeleted && st.hideDeleted) {
			st.hideDeleted = false;
			hideCutInput.checked = false;
		}
		splitSummary.textContent = `${kept.length} of ${total} parts · ${formatTime(totalKeptDuration())}`;
		let orderNum = 0;
		partsList.replaceChildren(
			...st.clips.map((c, idx) => {
				const num = c.deleted ? "Cut" : `#${++orderNum}`;
				const len = Math.max(0, c.end - c.start);
				const cls = `trim-part${c.id === st.selectedId ? " selected" : ""}${c.deleted ? " deleted" : ""}`;
				return h(
					"div",
					{
						class: cls,
						"data-id": String(c.id),
						role: "listitem",
						onclick: () => {
							st.selectedId = c.id;
							st.playClipId = c.id;
							player.currentTime = c.start;
							highlightActive();
							tick();
						},
					},
					h("span", { class: "trim-part-num" }, num),
					h("span", { class: "trim-part-info", title: `${formatTime(c.start)} – ${formatTime(c.end)}` }, `${formatTime(len)} (${formatTime(c.start)}–${formatTime(c.end)})`),
					h(
						"button",
						{
							class: "btn icon subtle up",
							type: "button",
							title: "Move up",
							"aria-label": "Move up",
							disabled: idx === 0,
							onclick: (e) => {
								e.stopPropagation();
								moveClip(idx, -1);
							},
						},
						iconEl("chevron_down", 14),
					),
					h(
						"button",
						{
							class: "btn icon subtle",
							type: "button",
							title: "Move down",
							"aria-label": "Move down",
							disabled: idx === total - 1,
							onclick: (e) => {
								e.stopPropagation();
								moveClip(idx, 1);
							},
						},
						iconEl("chevron_down", 14),
					),
					h(
						"button",
						{
							class: "btn icon subtle",
							type: "button",
							title: c.deleted ? "Restore part" : "Delete part",
							"aria-label": c.deleted ? "Restore part" : "Delete part",
							onclick: (e) => {
								e.stopPropagation();
								toggleClipDeleted(c.id);
							},
						},
						iconEl(c.deleted ? "arrow_undo" : "delete", 14),
					),
				);
			}),
		);
	}

	function moveClip(idx, by) {
		const j = idx + by;
		if (j < 0 || j >= st.clips.length) return;
		[st.clips[idx], st.clips[j]] = [st.clips[j], st.clips[idx]];
		draw();
		name();
		tick();
	}

	function toggleClipDeleted(id) {
		const c = st.clips.find((x) => x.id === id);
		if (!c) return;
		c.deleted = !c.deleted;
		st.selectedId = c.id;
		updateHint();
		draw();
		name();
		tick();
	}

	function toggleDeleteSelected() {
		const target = getDeleteTarget();
		if (target) toggleClipDeleted(target.id);
	}

	function resetClips() {
		st.clips = [{ id: nextId++, start: 0, end: dur, deleted: false }];
		st.hideDeleted = false;
		hideCutInput.checked = false;
		st.selectedId = st.clips[0].id;
		st.playClipId = st.clips[0].id;
		updateHint();
		draw();
		name();
		tick();
	}

	const pct = (t) => `${dur > 0 ? (t / dur) * 100 : 0}%`;
	function draw() {
		const split = st.mode === "split";
		const cut = st.mode === "cut";
		ruler.style.display = split ? "" : "none";
		clipsLane.style.display = split ? "flex" : "none";
		head.classList.toggle("draggable", split);
		baseStrip.style.display = split ? "none" : "";
		wave.style.display = split ? "none" : "";
		sel.style.display = split ? "none" : "";
		shadeL.style.display = shadeR.style.display = split ? "none" : "";
		marks.style.display = split ? "none" : "";
		if (split) {
			renderClips();
			renderPartsList();
		} else {
			sel.style.left = pct(st.start);
			sel.style.width = pct(st.end - st.start);
			shadeL.style.width = cut ? "0" : pct(st.start);
			shadeR.style.width = cut ? "0" : pct(dur - st.end);
			sel.style.background = cut ? "rgba(0,0,0,.6)" : "transparent";
			marks.replaceChildren();
			startOut.textContent = formatTime(st.start);
			endOut.textContent = formatTime(st.end);
			const kept = cut ? dur - (st.end - st.start) : st.end - st.start;
			lenOut.textContent = formatTime(kept);
			paintWave();
		}
	}

	function positionSplitHead(active) {
		if (!active) {
			head.style.display = "none";
			return;
		}
		const el = clipsLane.querySelector(`.trim-clip[data-id="${active.id}"]`);
		if (!el) {
			head.style.display = "none";
			return;
		}
		const len = Math.max(0.05, active.end - active.start);
		const frac = Math.min(1, Math.max(0, (player.currentTime - active.start) / len));
		head.style.display = "";
		head.style.left = `${el.offsetLeft + frac * el.offsetWidth}px`;
	}

	function advanceSplitPlayback() {
		if (player.paused || st.mode !== "split") return;
		const active = getActiveClip(player.currentTime);
		if (!active) return;
		if (active.deleted) {
			const next = nextKeptAfter(active.id);
			if (next) {
				st.playClipId = next.id;
				st.selectedId = next.id;
				player.currentTime = next.start;
				highlightActive();
			} else player.pause();
			return;
		}
		if (player.currentTime >= active.end - 0.04) {
			const next = nextKeptAfter(active.id);
			if (next) {
				st.playClipId = next.id;
				st.selectedId = next.id;
				player.currentTime = next.start;
				highlightActive();
			} else {
				player.pause();
				player.currentTime = active.end;
			}
		}
	}

	function tick() {
		if (st.mode === "split") {
			advanceSplitPlayback();
			const active = getActiveClip(player.currentTime);
			if (active) st.playClipId = active.id;
			positionSplitHead(active);
			const total = totalKeptDuration();
			if (active && active.deleted) now.textContent = `Cut / ${formatTime(total)}`;
			else if (active) {
				const local = Math.min(active.end - active.start, Math.max(0, player.currentTime - active.start));
				now.textContent = `${formatTime(shiftedOffsetOf(active.id) + local)} / ${formatTime(total)}`;
			} else now.textContent = `${formatTime(0)} / ${formatTime(total)}`;
		} else {
			head.style.display = "";
			head.style.left = pct(player.currentTime);
			now.textContent = `${formatTime(player.currentTime)} / ${formatTime(dur)}`;
			if (!player.paused) {
				// playback follows the edit: keep plays the part, cut skips it
				if (st.mode === "keep" && player.currentTime >= st.end) {
					player.pause();
					player.currentTime = st.end;
				}
				if (st.mode === "cut" && player.currentTime >= st.start && player.currentTime < st.end) player.currentTime = st.end;
			}
		}
		if (!player.paused) requestAnimationFrame(tick);
	}

	function toggleplay() {
		if (player.paused) {
			if (st.mode === "keep" && (player.currentTime < st.start || player.currentTime >= st.end - 0.05)) player.currentTime = st.start;
			if (st.mode === "split") {
				const kept = keptClips();
				if (!kept.length) return;
				const active = getActiveClip(player.currentTime);
				const atEnd = !active || kept.findIndex((k) => k.id === active.id) === kept.length - 1 && player.currentTime >= active.end - 0.05;
				if (!active || active.deleted || atEnd) {
					st.playClipId = kept[0].id;
					st.selectedId = kept[0].id;
					player.currentTime = kept[0].start;
					highlightActive();
				}
			}
			player.play();
		} else player.pause();
	}
	player.addEventListener("play", () => {
		playBtn.replaceChildren(iconEl("pause"));
		tick();
	});
	player.addEventListener("pause", () => playBtn.replaceChildren(iconEl("play")));
	player.addEventListener("timeupdate", () => {
		if (st.mode === "split" && !player.paused) advanceSplitPlayback();
		if (player.paused) tick();
	});
	player.addEventListener("ended", () => {
		if (st.mode !== "split") return;
		const active = st.clips.find((c) => c.id === st.playClipId) || getActiveClip(player.currentTime);
		const next = active ? nextKeptAfter(active.id) : null;
		if (next && next.id !== active.id) {
			st.playClipId = next.id;
			st.selectedId = next.id;
			player.currentTime = next.start;
			highlightActive();
			player.play();
		}
	});

	function setIn() {
		st.start = Math.min(player.currentTime, st.end - 0.1);
		draw();
	}
	function setOut() {
		st.end = Math.max(player.currentTime, st.start + 0.1);
		draw();
	}
	function splitAtPlayhead() {
		const t = player.currentTime;
		const idx = st.clips.findIndex((c) => t > c.start + 0.05 && t < c.end - 0.05);
		if (idx < 0) return;
		const c = st.clips[idx];
		const left = { id: nextId++, start: c.start, end: t, deleted: c.deleted };
		const right = { id: nextId++, start: t, end: c.end, deleted: c.deleted };
		st.clips.splice(idx, 1, left, right);
		st.selectedId = left.id;
		st.playClipId = left.id;
		updateHint();
		draw();
		name();
		tick();
	}

	const timeAt = (e) => {
		const r = track.getBoundingClientRect();
		return Math.min(dur, Math.max(0, ((e.clientX - r.left) / r.width) * dur));
	};

	let drag = null;
	track.addEventListener("pointerdown", (e) => {
		if (st.mode === "split") return;
		track.setPointerCapture(e.pointerId);
		const g = e.target.dataset?.grip;
		const t = timeAt(e);
		if (g) drag = { what: g };
		else if (e.target === sel) drag = { what: "move", from: t, s: st.start, e: st.end };
		else {
			drag = { what: "seek" };
			player.currentTime = t;
			tick();
		}
	});
	track.addEventListener("pointermove", (e) => {
		if (!drag) return;
		const t = timeAt(e);
		if (drag.what === "in") {
			st.start = Math.min(t, st.end - 0.1);
			player.currentTime = st.start;
		} else if (drag.what === "out") {
			st.end = Math.max(t, st.start + 0.1);
			player.currentTime = st.end;
		} else if (drag.what === "move") {
			const len = drag.e - drag.s;
			st.start = Math.min(Math.max(0, drag.s + t - drag.from), dur - len);
			st.end = st.start + len;
		} else player.currentTime = t;
		draw();
		tick();
	});
	track.addEventListener("pointerup", () => (drag = null));

	// instant live scrubbing helper for the playhead, ruler, and unsplit Split lane
	let splitScrub = { active: false, wasPlaying: false };
	const seekAtSplitX = (clientX) => {
		const laneRect = clipsLane.getBoundingClientRect();
		const x = Math.min(laneRect.width, Math.max(0, clientX - laneRect.left));
		const els = [...clipsLane.querySelectorAll(".trim-clip")];
		if (!els.length) return;
		let hit = els.find((el) => x >= el.offsetLeft && x <= el.offsetLeft + el.offsetWidth);
		if (!hit) hit = x <= els[0].offsetLeft ? els[0] : els[els.length - 1];
		const c = st.clips.find((item) => String(item.id) === hit.dataset.id);
		if (!c) return;
		const frac = hit.offsetWidth > 0 ? Math.min(1, Math.max(0, (x - hit.offsetLeft) / hit.offsetWidth)) : 0;
		st.selectedId = c.id;
		st.playClipId = c.id;
		player.currentTime = c.start + frac * (c.end - c.start);
		highlightActive();
		tick();
	};
	const startSplitScrub = (target, e) => {
		e.stopPropagation();
		target.setPointerCapture(e.pointerId);
		splitScrub = { active: true, wasPlaying: !player.paused };
		if (!player.paused) player.pause();
		head.classList.add("scrubbing");
		seekAtSplitX(e.clientX);
	};
	const moveSplitScrub = (e) => {
		if (splitScrub.active) seekAtSplitX(e.clientX);
	};
	const endSplitScrub = () => {
		if (!splitScrub.active) return;
		const resume = splitScrub.wasPlaying;
		splitScrub = { active: false, wasPlaying: false };
		head.classList.remove("scrubbing");
		if (resume) player.play();
	};

	// grabbing the playhead line itself in Split mode scrubs with instant preview
	head.addEventListener("pointerdown", (e) => {
		if (st.mode === "split") startSplitScrub(head, e);
	});
	head.addEventListener("pointermove", moveSplitScrub);
	head.addEventListener("pointerup", endSplitScrub);
	head.addEventListener("pointercancel", endSplitScrub);

	// magnetic drag-and-drop reordering and click-to-seek on the unified Split lane
	let clipDrag = null;
	clipsLane.addEventListener("pointerdown", (e) => {
		if (e.target.closest(".trim-clip-act")) return;
		if (visibleClips().length < 2) {
			startSplitScrub(clipsLane, e);
			return;
		}
		const el = e.target.closest(".trim-clip");
		if (!el) return;
		const id = Number(el.dataset.id);
		const r = el.getBoundingClientRect();
		clipsLane.setPointerCapture(e.pointerId);
		clipDrag = {
			clipId: id,
			startX: e.clientX,
			started: false,
			clickOffset: e.clientX - r.left,
			clickWidth: r.width,
		};
	});
	clipsLane.addEventListener("pointermove", (e) => {
		if (splitScrub.active) {
			moveSplitScrub(e);
			return;
		}
		if (!clipDrag) return;
		if (!clipDrag.started) {
			if (Math.abs(e.clientX - clipDrag.startX) < 6 || visibleClips().length < 2) return;
			clipDrag.started = true;
			const el = clipsLane.querySelector(`.trim-clip[data-id="${clipDrag.clipId}"]`);
			if (el) el.classList.add("dragging");
		}
		const laneRect = clipsLane.getBoundingClientRect();
		const x = e.clientX - laneRect.left;
		const others = [...clipsLane.querySelectorAll(".trim-clip")].filter((el) => Number(el.dataset.id) !== clipDrag.clipId);
		const targetVisIdx = others.filter((el) => el.offsetLeft + el.offsetWidth / 2 < x).length;
		const curIdx = st.clips.findIndex((c) => c.id === clipDrag.clipId);
		if (curIdx < 0) return;
		const nextClips = [...st.clips];
		const [moved] = nextClips.splice(curIdx, 1);
		let insertAt;
		if (targetVisIdx >= others.length) {
			const lastId = others.length ? Number(others[others.length - 1].dataset.id) : null;
			insertAt = lastId != null ? nextClips.findIndex((c) => c.id === lastId) + 1 : nextClips.length;
		} else {
			const beforeId = Number(others[targetVisIdx].dataset.id);
			insertAt = nextClips.findIndex((c) => c.id === beforeId);
		}
		if (insertAt < 0) insertAt = nextClips.length;
		if (insertAt !== curIdx) {
			nextClips.splice(insertAt, 0, moved);
			st.clips = nextClips;
			renderClips(clipDrag.clipId);
			renderPartsList();
			name();
			tick();
		}
	});
	const endClipDrag = () => {
		if (splitScrub.active) {
			endSplitScrub();
			return;
		}
		if (!clipDrag) return;
		const d = clipDrag;
		clipDrag = null;
		if (!d.started) {
			const c = st.clips.find((x) => x.id === d.clipId);
			if (c) {
				const frac = d.clickWidth > 0 ? Math.min(1, Math.max(0, d.clickOffset / d.clickWidth)) : 0;
				st.selectedId = c.id;
				st.playClipId = c.id;
				player.currentTime = c.start + frac * (c.end - c.start);
				highlightActive();
				tick();
			}
		} else {
			draw();
			name();
			tick();
		}
	};
	clipsLane.addEventListener("pointerup", endClipDrag);
	clipsLane.addEventListener("pointercancel", endClipDrag);

	// scrubbing along the integrated top ruler in Split mode
	ruler.addEventListener("pointerdown", (e) => {
		if (st.mode === "split") startSplitScrub(ruler, e);
	});
	ruler.addEventListener("pointermove", moveSplitScrub);
	ruler.addEventListener("pointerup", endSplitScrub);
	ruler.addEventListener("pointercancel", endSplitScrub);

	function stepSplit(delta) {
		const vis = visibleClips();
		if (!vis.length) return;
		const cur = getActiveClip(player.currentTime) || vis[0];
		const idx = vis.findIndex((c) => c.id === cur.id);
		const nextT = player.currentTime + delta;
		if (delta < 0 && nextT < cur.start && idx > 0) {
			const prev = vis[idx - 1];
			st.playClipId = prev.id;
			st.selectedId = prev.id;
			player.currentTime = Math.max(prev.start, prev.end + delta);
			highlightActive();
		} else if (delta > 0 && nextT > cur.end && idx >= 0 && idx < vis.length - 1) {
			const next = vis[idx + 1];
			st.playClipId = next.id;
			st.selectedId = next.id;
			player.currentTime = Math.min(next.end, next.start + delta);
			highlightActive();
		} else player.currentTime = Math.min(cur.end, Math.max(cur.start, nextT));
	}

	addEventListener("keydown", (e) => {
		if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
		const step = video && info.fps ? 1 / info.fps : 0.1;
		if (e.key === " ") {
			e.preventDefault();
			toggleplay();
		} else if (e.key === "i" || e.key === "I") setIn();
		else if (e.key === "o" || e.key === "O") setOut();
		else if ((e.key === "m" || e.key === "M") && !gif) {
			if (st.mode !== "split") {
				modeSeg.select("split");
				st.mode = "split";
				selectionBox.style.display = "none";
				splitBox.style.display = "";
			}
			splitAtPlayhead();
		} else if ((e.key === "Delete" || e.key === "Backspace") && !gif && st.mode === "split") {
			e.preventDefault();
			toggleDeleteSelected();
		} else if (e.key === "ArrowLeft") {
			const d = -(e.shiftKey ? 1 : step);
			if (st.mode === "split") stepSplit(d);
			else player.currentTime = Math.max(0, player.currentTime + d);
		} else if (e.key === "ArrowRight") {
			const d = e.shiftKey ? 1 : step;
			if (st.mode === "split") stepSplit(d);
			else player.currentTime = Math.min(dur, player.currentTime + d);
		} else return;
		tick();
	});
	addEventListener("resize", () => {
		paintWave();
		if (st.mode === "split") {
			paintClipWaves();
			renderRuler();
			tick();
		}
	});
	requestAnimationFrame(() => {
		paintWave();
		draw();
		tick();
	});
}
