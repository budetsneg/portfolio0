(() => {
  const data = window.PORTFOLIO_DATA;
  if (!data) return;

  const svg = document.getElementById("tree-svg");
  const treeCanvas = document.getElementById("tree-canvas");
  const parallaxLayer = document.getElementById("tree-parallax-layer");
  const cursorGlow = document.getElementById("cursor-glow");
  const particlesLayer = document.getElementById("space-particles");
  const nodesLayer = document.getElementById("tree-nodes");
  const projectDock = document.getElementById("project-dock");
  const aboutOpenBtn = document.getElementById("about-open-btn");
  const aboutDrawer = document.getElementById("about-drawer");
  const aboutBackdrop = document.getElementById("about-drawer-backdrop");
  const aboutCloseBtn = document.getElementById("about-drawer-close");
  const aboutBody = document.getElementById("about-drawer-body");
  const hoverWindow = document.getElementById("hover-window");
  const hoverContent = document.getElementById("hover-window-content");
  const caseModal = document.getElementById("case-modal");
  const caseModalBody = document.getElementById("case-modal-body");
  const caseModalClose = document.getElementById("case-modal-close");
  const caseModalBackdrop = document.getElementById("case-modal-backdrop");
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxCaption = document.getElementById("lightbox-caption");
  const lightboxClose = document.getElementById("lightbox-close");
  const lightboxBackdrop = document.getElementById("lightbox-backdrop");
  const lightboxPrev = document.getElementById("lightbox-prev");
  const lightboxNext = document.getElementById("lightbox-next");

  const SVG_NS = "http://www.w3.org/2000/svg";
  const W = data.tree.width;   // 1200
  const H = data.tree.height;  // 760

  const branchPathMap = new Map(); // segmentId -> SVGPathElement
  const nodeWrapMap = new Map();
  const dockPillMap = new Map();

  let activeNodeId = null;
  let hideTimer = null;
  let currentLightboxImages = [];
  let currentLightboxIndex = 0;

  // Заголовок
  document.getElementById("owner-title").textContent = data.owner.title;
  document.getElementById("owner-subtitle").textContent = data.owner.subtitle;

  // --- Мягкие атмосферные пылинки на фоне ---
  function initDustMotes() {
    if (!particlesLayer) return;
    const count = 24;
    for (let i = 0; i < count; i++) {
      const el = document.createElement("span");
      el.className = "dust-mote";
      const size = (1.6 + (i % 4) * 0.75).toFixed(1);
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.left = `${((i * 41) % 94) + 3}%`;
      el.style.top = `${((i * 29) % 86) + 8}%`;
      el.style.setProperty("--mote-op", (0.14 + (i % 3) * 0.08).toFixed(2));
      el.style.animationDuration = `${11 + (i % 7) * 2.4}s`;
      el.style.animationDelay = `${-(i * 1.3)}s`;
      particlesLayer.appendChild(el);
    }
  }

  // --- Плавный параллакс от движения мыши ---
  function initMouseParallax() {
    let targetX = 0, targetY = 0;
    let curX = 0, curY = 0;
    let glowX = window.innerWidth * 0.5;
    let glowY = window.innerHeight * 0.55;
    let curGlowX = glowX, curGlowY = glowY;

    window.addEventListener("mousemove", (e) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;  // -1..1
      const ny = (e.clientY / window.innerHeight - 0.5) * 2; // -1..1
      targetX = -nx * 14;
      targetY = -ny * 9;
      glowX = e.clientX;
      glowY = e.clientY;
    }, { passive: true });

    function tick() {
      curX += (targetX - curX) * 0.065;
      curY += (targetY - curY) * 0.065;
      curGlowX += (glowX - curGlowX) * 0.08;
      curGlowY += (glowY - curGlowY) * 0.08;

      if (parallaxLayer) {
        parallaxLayer.style.transform = `translate3d(${curX.toFixed(2)}px, ${curY.toFixed(2)}px, 0)`;
      }
      if (cursorGlow) {
        cursorGlow.style.left = `${curGlowX.toFixed(1)}px`;
        cursorGlow.style.top = `${curGlowY.toFixed(1)}px`;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // --- Выдвижная панель «О себе» ---
  function renderAboutDrawer() {
    if (!aboutBody || !data.about) return;
    const itemsHtml = data.about.highlights
      .map(
        (h) => `
          <article class="about-item">
            <div class="about-item__head">
              <span class="about-item__tag">${h.tag}</span>
              <span class="about-item__num">${h.index}</span>
            </div>
            <h3 class="about-item__title">${h.title}</h3>
            <p class="about-item__text">${h.text}</p>
          </article>
        `
      )
      .join("");

    aboutBody.innerHTML = `
      <div class="modal-kicker">Профиль · Опыт</div>
      <h2 class="about-title">${data.about.heading}</h2>
      <p class="about-lead">${data.about.lead}</p>
      <div class="about-list">${itemsHtml}</div>
    `;
  }

  function openAboutDrawer() {
    hideHoverWindowImmediate();
    aboutDrawer.classList.add("about-drawer--open");
    aboutDrawer.setAttribute("aria-hidden", "false");
  }

  function closeAboutDrawer() {
    aboutDrawer.classList.remove("about-drawer--open");
    aboutDrawer.setAttribute("aria-hidden", "true");
  }

  if (aboutOpenBtn) aboutOpenBtn.addEventListener("click", openAboutDrawer);
  if (aboutCloseBtn) aboutCloseBtn.addEventListener("click", closeAboutDrawer);
  if (aboutBackdrop) aboutBackdrop.addEventListener("click", closeAboutDrawer);

  // Строго беззвучное видео
  function enforceSilentVideo(videoEl) {
    if (!videoEl) return;
    videoEl.muted = true;
    videoEl.defaultMuted = true;
    videoEl.volume = 0;
    videoEl.addEventListener("volumechange", () => {
      if (!videoEl.muted || videoEl.volume !== 0) {
        videoEl.muted = true;
        videoEl.volume = 0;
      }
    });
    const p = videoEl.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  }

  let growthAnimFrame = null;

  function addSvgPath(d, cls, id) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", cls);
    if (id) {
      p.dataset.segId = id;
      branchPathMap.set(id, p);
    }
    svg.appendChild(p);
    return p;
  }

  function addSapPulse(d, delaySec) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", "tree-sap-pulse");
    p.style.animationDelay = `${delaySec}s`;
    svg.appendChild(p);
    return p;
  }

  function addSvgCircle(cx, cy, r, cls, fill) {
    const c = document.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", cx);
    c.setAttribute("cy", cy);
    c.setAttribute("r", r);
    if (cls) c.setAttribute("class", cls);
    if (fill) c.setAttribute("fill", fill);
    svg.appendChild(c);
    return c;
  }

  function createSparkGroup() {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "grow-spark");
    g.style.opacity = "0";

    const halo = document.createElementNS(SVG_NS, "circle");
    halo.setAttribute("r", "15");
    halo.setAttribute("fill", "url(#spark-glow)");
    const core = document.createElementNS(SVG_NS, "circle");
    core.setAttribute("r", "3.8");
    core.setAttribute("fill", "#fff6e5");

    g.appendChild(halo);
    g.appendChild(core);
    svg.appendChild(g);
    return g;
  }

  function placeAt(el, x, y) {
    el.style.left = `${(x / W) * 100}%`;
    el.style.top = `${(y / H) * 100}%`;
  }

  // --- Построение живого вертикального древа с покадровым rAF-прорастанием ---
  function renderVerticalTree() {
    if (growthAnimFrame) cancelAnimationFrame(growthAnimFrame);
    treeCanvas.classList.remove("tree-canvas--breathing");
    branchPathMap.clear();
    nodeWrapMap.clear();
    dockPillMap.clear();
    svg.innerHTML = "";
    nodesLayer.innerHTML = "";
    if (projectDock) projectDock.innerHTML = "";

    // SVG градиенты ствола и светящейся искры-кончика
    const defs = document.createElementNS(SVG_NS, "defs");
    defs.innerHTML = `
      <linearGradient id="trunk-grad" x1="0%" y1="100%" x2="0%" y2="0%">
        <stop offset="0%" stop-color="#9e7f56"/>
        <stop offset="50%" stop-color="#d8b98c"/>
        <stop offset="100%" stop-color="#f3dfc0"/>
      </linearGradient>
      <radialGradient id="spark-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fff4dd" stop-opacity="0.95"/>
        <stop offset="45%" stop-color="#e8c897" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="#d4b487" stop-opacity="0"/>
      </radialGradient>
    `;
    svg.appendChild(defs);

    const root = data.tree.root;
    const jLow = data.tree.junctions.lower;
    const jUp = data.tree.junctions.upper;

    // Список анимационных треков прорастания (в миллисекундах)
    const growTracks = [];
    const registerTrack = (pathEl, startMs, durMs, withSpark, onDone) => {
      const len = pathEl.getTotalLength() || 200;
      pathEl.style.strokeDasharray = `${len}`;
      pathEl.style.strokeDashoffset = `${len}`;
      const spark = withSpark ? createSparkGroup() : null;
      growTracks.push({ pathEl, len, startMs, durMs, spark, onDone, started: false, finished: false });
    };

    // 1. Горизонт и корни (0..520 мс)
    const hLeft = addSvgPath(`M ${root.x} ${root.y} Q 480 ${root.y - 2} 350 ${root.y + 4}`, "tree-horizon");
    const hRight = addSvgPath(`M ${root.x} ${root.y} Q 720 ${root.y - 2} 850 ${root.y + 4}`, "tree-horizon");
    registerTrack(hLeft, 80, 460, false);
    registerTrack(hRight, 80, 460, false);

    const rootPaths = [
      `M ${root.x} ${root.y} C 565 ${root.y + 18}, 520 ${root.y + 24}, 472 ${root.y + 44}`,
      `M ${root.x} ${root.y} C 635 ${root.y + 18}, 680 ${root.y + 24}, 728 ${root.y + 44}`,
      `M ${root.x} ${root.y} C 585 ${root.y + 26}, 562 ${root.y + 38}, 538 ${root.y + 52}`,
      `M ${root.x} ${root.y} C 615 ${root.y + 26}, 638 ${root.y + 38}, 662 ${root.y + 52}`
    ];
    rootPaths.forEach((d, i) => registerTrack(addSvgPath(d, "tree-root-tendril"), 120 + i * 40, 420, false));

    // 2. Ствол снизу вверх: корень -> нижнее разветвление (220..760 мс) -> верхнее (740..1300 мс)
    const dTrunkLow = `M ${root.x} ${root.y} C 594 642, 606 592, ${jLow.x} ${jLow.y}`;
    const dTrunkMid = `M ${jLow.x} ${jLow.y} C 607 478, 593 412, ${jUp.x} ${jUp.y}`;

    const pTrunkLow = addSvgPath(dTrunkLow, "tree-branch tree-branch--trunk-low", "trunk-low");
    const pTrunkMid = addSvgPath(dTrunkMid, "tree-branch tree-branch--trunk-mid", "trunk-mid");

    const jLowDot = addSvgCircle(jLow.x, jLow.y, 4, "tree-bud", "#f0d9b5");
    const jUpDot = addSvgCircle(jUp.x, jUp.y, 4, "tree-bud", "#f0d9b5");

    registerTrack(pTrunkLow, 220, 540, true, () => jLowDot.classList.add("tree-bud--grown"));
    registerTrack(pTrunkMid, 740, 560, true, () => jUpDot.classList.add("tree-bud--grown"));

    // 3. Декоративные веточки и почки (распускаются вслед за ветвями)
    const twigs = [
      { d: "M 498 486 C 468 450, 444 432, 418 418", bx: 418, by: 418, start: 1120 },
      { d: "M 702 486 C 732 450, 756 432, 782 418", bx: 782, by: 418, start: 1160 },
      { d: "M 455 272 C 428 232, 405 212, 376 196", bx: 376, by: 196, start: 1620 },
      { d: "M 745 272 C 772 232, 795 212, 824 196", bx: 824, by: 196, start: 1660 },
      { d: "M 600 260 C 566 226, 540 202, 514 188", bx: 514, by: 188, start: 1760 },
      { d: "M 600 260 C 634 226, 660 202, 686 188", bx: 686, by: 188, start: 1800 }
    ];
    twigs.forEach((tw) => {
      const tp = addSvgPath(tw.d, "tree-twig");
      const bud = addSvgCircle(tw.bx, tw.by, 2.5, "tree-bud");
      registerTrack(tp, tw.start, 460, false, () => bud.classList.add("tree-bud--grown"));
    });

    // 4. Ветви к 5 кружочкам проектов + сами кружочки (расцветают строго при приходе искры!)
    const sapPulses = [];

    data.nodes.forEach((node, idx) => {
      const start = node.junction === "lower" ? jLow : jUp;
      let dLimb = "";

      if (node.x === start.x) {
        dLimb = `M ${start.x} ${start.y} C 594 265, 606 195, ${node.x} ${node.y}`;
      } else if (node.x < start.x) {
        const midX = start.x - (start.x - node.x) * 0.52;
        const liftY = node.junction === "lower" ? node.y - 36 : node.y - 44;
        dLimb = `M ${start.x} ${start.y} C ${start.x - 75} ${start.y - 38}, ${midX} ${liftY}, ${node.x} ${node.y}`;
      } else {
        const midX = start.x + (node.x - start.x) * 0.52;
        const liftY = node.junction === "lower" ? node.y - 36 : node.y - 44;
        dLimb = `M ${start.x} ${start.y} C ${start.x + 75} ${start.y - 38}, ${midX} ${liftY}, ${node.x} ${node.y}`;
      }

      const limbPath = addSvgPath(dLimb, "tree-branch tree-branch--limb", `limb-${node.id}`);

      const fullPulsePath =
        node.junction === "lower"
          ? `${dTrunkLow} ${dLimb.replace(/^M [^ ]+ [^ ]+/, "")}`
          : `${dTrunkLow} ${dTrunkMid.replace(/^M [^ ]+ [^ ]+/, "")} ${dLimb.replace(/^M [^ ]+ [^ ]+/, "")}`;
      sapPulses.push(addSapPulse(fullPulsePath, idx * 1.1));

      // Создаём DOM-кружочек проекта
      const wrap = document.createElement("div");
      wrap.className = "node-wrap";
      placeAt(wrap, node.x, node.y);

      const bloom = document.createElement("div");
      bloom.className = "node-bloom";

      const isApex = node.id === "jk-alva";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `node-circle${isApex ? " node-circle--apex" : ""}`;
      btn.setAttribute("aria-label", `${node.title} — ${node.subtitle}`);
      btn.dataset.nodeId = node.id;

      btn.innerHTML = `
        <span class="node-birth-ring"></span>
        <img class="node-circle__thumb" src="${node.thumb}" alt="${node.title}" />
        <span class="node-circle__badge">${node.number}</span>
      `;
      const birthRing = btn.querySelector(".node-birth-ring");

      const caption = document.createElement("div");
      caption.className = "node-caption";
      caption.innerHTML = `
        <div class="node-caption__title">${node.title}</div>
        <div class="node-caption__meta">${node.statusLabel}</div>
      `;

      bloom.appendChild(btn);
      bloom.appendChild(caption);
      wrap.appendChild(bloom);
      nodesLayer.appendChild(wrap);
      nodeWrapMap.set(node.id, wrap);

      const startMs = node.junction === "lower" ? 760 : (node.x === start.x ? 1320 : 1280);
      const durMs = node.junction === "lower" ? 780 : (node.x === start.x ? 760 : 840);
      registerTrack(limbPath, startMs, durMs, true, () => {
        bloom.classList.add("node-bloom--visible");
        if (birthRing) birthRing.classList.add("node-birth-ring--burst");
      });

      btn.addEventListener("mouseenter", () => showHoverWindow(node, btn));
      btn.addEventListener("focus", () => showHoverWindow(node, btn));
      btn.addEventListener("mouseleave", scheduleHideHoverWindow);
      btn.addEventListener("blur", scheduleHideHoverWindow);
      btn.addEventListener("click", () => {
        hideHoverWindowImmediate();
        openCaseModal(node);
      });

      if (projectDock) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "dock-pill";
        pill.dataset.dockId = node.id;
        pill.innerHTML = `<span class="dock-pill__num">${node.number}</span><span>${node.title}</span>`;
        pill.addEventListener("mouseenter", () => setTreeFocus(node));
        pill.addEventListener("mouseleave", () => {
          if (!activeNodeId) setTreeFocus(null);
        });
        pill.addEventListener("click", () => {
          hideHoverWindowImmediate();
          openCaseModal(node);
        });
        projectDock.appendChild(pill);
        dockPillMap.set(node.id, pill);
      }
    });

    // 5. Корневое семя внизу (поверх всех путей)
    addSvgCircle(root.x, root.y, 26, "root-seed-ring");
    addSvgCircle(root.x, root.y, 13, "root-seed-ring");
    addSvgCircle(root.x, root.y, 6, "", "#fff2d8");

    // 6. Покадровый rAF-цикл роста древа (плавная кубическая кривая + искры на кончиках)
    const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
    let t0 = null;

    function animateGrowth(now) {
      if (t0 === null) t0 = now;
      const elapsed = now - t0;
      let allDone = true;

      for (let i = 0; i < growTracks.length; i++) {
        const tr = growTracks[i];
        if (tr.finished) continue;

        if (elapsed < tr.startMs) {
          allDone = false;
          continue;
        }

        if (!tr.started) {
          tr.started = true;
          if (tr.pathEl.classList.contains("tree-branch")) tr.pathEl.classList.add("tree-branch--growing");
        }

        const raw = Math.min(1, (elapsed - tr.startMs) / tr.durMs);
        const eased = easeOutCubic(raw);
        tr.pathEl.style.strokeDashoffset = `${(tr.len * (1 - eased)).toFixed(2)}`;

        if (tr.spark) {
          const pt = tr.pathEl.getPointAtLength(tr.len * eased);
          tr.spark.setAttribute("transform", `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
          tr.spark.style.opacity = raw < 0.96 ? "1" : `${((1 - raw) / 0.04).toFixed(2)}`;
        }

        if (raw >= 1) {
          tr.finished = true;
          tr.pathEl.style.strokeDasharray = "none";
          tr.pathEl.style.strokeDashoffset = "0";
          tr.pathEl.classList.remove("tree-branch--growing");
          if (tr.spark) tr.spark.remove();
          if (tr.onDone) tr.onDone();
        } else {
          allDone = false;
        }
      }

      if (!allDone) {
        growthAnimFrame = requestAnimationFrame(animateGrowth);
      } else {
        growthAnimFrame = null;
        sapPulses.forEach((p) => p.classList.add("tree-sap-pulse--live"));
        treeCanvas.classList.add("tree-canvas--breathing");
      }
    }

    growthAnimFrame = requestAnimationFrame(animateGrowth);
  }

  // Клик по «Портфолио» в углу повторяет прорастание древа с нуля
  const navMark = document.querySelector(".nav-mark");
  if (navMark) {
    navMark.title = "Повторить анимацию прорастания древа";
    navMark.addEventListener("click", () => {
      hideHoverWindowImmediate();
      renderVerticalTree();
    });
  }

  // Подсветка пути от корня до активного кружочка + кинематографическое приглушение остальных
  function setTreeFocus(node) {
    branchPathMap.forEach((p) => p.classList.remove("tree-branch--active"));
    nodeWrapMap.forEach((w) => w.classList.remove("node-wrap--active"));
    dockPillMap.forEach((d) => d.classList.remove("dock-pill--active"));

    if (!node) {
      treeCanvas.classList.remove("tree-canvas--focusing");
      return;
    }

    treeCanvas.classList.add("tree-canvas--focusing");
    const tLow = branchPathMap.get("trunk-low");
    const tMid = branchPathMap.get("trunk-mid");
    const limb = branchPathMap.get(`limb-${node.id}`);
    if (tLow) tLow.classList.add("tree-branch--active");
    if (node.junction === "upper" && tMid) tMid.classList.add("tree-branch--active");
    if (limb) limb.classList.add("tree-branch--active");

    const wEl = nodeWrapMap.get(node.id);
    if (wEl) wEl.classList.add("node-wrap--active");
    const dEl = dockPillMap.get(node.id);
    if (dEl) dEl.classList.add("dock-pill--active");
  }

  function positionHoverWindow(anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    const winW = hoverWindow.offsetWidth || 498;
    const winH = hoverWindow.offsetHeight || 340;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 20;
    const margin = 16;

    // Если узел справа — открываем окно слева от него, если слева/по центру — справа
    const preferLeft = rect.left + rect.width / 2 > vw * 0.56;
    let left = preferLeft ? rect.left - winW - gap : rect.right + gap;
    if (left + winW + margin > vw) left = rect.left - winW - gap;
    if (left < margin) left = Math.max(margin, Math.min(vw - winW - margin, rect.left + rect.width / 2 - winW / 2));

    let top = rect.top + rect.height / 2 - winH / 2;
    top = Math.max(margin + 50, Math.min(vh - winH - margin - 54, top));

    hoverWindow.style.left = `${Math.round(left)}px`;
    hoverWindow.style.top = `${Math.round(top)}px`;
  }

  // Всплывающее окно при наведении
  function showHoverWindow(node, anchorEl) {
    clearTimeout(hideTimer);
    setTreeFocus(node);

    const isSame = activeNodeId === node.id && hoverWindow.classList.contains("hover-window--visible");
    activeNodeId = node.id;

    if (!isSame) {
      const tagsHtml = (node.tags || []).map((t) => `<span class="tag-chip">${t}</span>`).join("");

      if (node.type === "media-campaign") {
        const thumbsHtml = (node.images || [])
          .map(
            (img, idx) => `
              <button class="hw-thumb-btn" type="button" data-thumb-index="${idx}" title="${img.title}">
                <img src="${img.src}" alt="${img.title}" loading="eager" />
              </button>
            `
          )
          .join("");

        hoverContent.innerHTML = `
          <div class="hw-ready">
            <div class="hw-video-box">
              <video id="hover-preview-video" src="${node.video.src}" poster="${node.video.poster}" muted autoplay loop playsinline disablepictureinpicture></video>
              <span class="hw-muted-badge">без звука · ${node.video.duration}</span>
            </div>
            <div class="hw-info">
              <div class="hw-eyebrow"><span>${node.category}</span><span>${node.year}</span></div>
              <h2 class="hw-title">${node.title}</h2>
              <p class="hw-subtitle">${node.subtitle}</p>
              <p class="hw-summary">${node.summary}</p>
              <div class="hw-thumbs-label">Серия кадров (${node.images.length}) — клик для увеличения</div>
              <div class="hw-thumbs">${thumbsHtml}</div>
              <div class="hw-tags">${tagsHtml}</div>
              <button class="hw-cta" type="button" id="hw-open-case">
                <span>Открыть полный проект и пайплайн</span><span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        `;
        enforceSilentVideo(document.getElementById("hover-preview-video"));
        hoverContent.querySelectorAll(".hw-thumb-btn").forEach((tb) => {
          tb.addEventListener("click", (e) => {
            e.stopPropagation();
            openLightbox(node.images, Number(tb.dataset.thumbIndex || 0));
          });
        });
      } else if (node.type === "rop-audit") {
        const scoreRowsHtml = (node.calls || [])
          .map(
            (c) => `
              <div class="hw-score-row">
                <div class="hw-score-row__meta">
                  <div class="hw-score-row__name">${c.shortLabel} (${c.duration})</div>
                  <div class="hw-score-row__note">${c.verdictShort}</div>
                </div>
                <span class="score-pill score-pill--${c.scoreTone}">${c.score}/100</span>
              </div>
            `
          )
          .join("");

        hoverContent.innerHTML = `
          <div class="hw-ready">
            <div class="hw-rop-visual">
              <img src="${node.thumb}" alt="${node.title}" />
              <span class="hw-muted-badge">2 звонка · AI-разбор</span>
            </div>
            <div class="hw-info">
              <div class="hw-eyebrow"><span>${node.category}</span><span>${node.year}</span></div>
              <h2 class="hw-title">${node.title}</h2>
              <p class="hw-subtitle">${node.subtitle}</p>
              <div class="hw-rop-scores">${scoreRowsHtml}</div>
              <div class="hw-tags">${tagsHtml}</div>
              <button class="hw-cta" type="button" id="hw-open-case">
                <span>Открыть интерактивный разбор и CRM</span><span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        `;
      } else if (node.type === "kp-bot") {
        hoverContent.innerHTML = `
          <div class="hw-info">
            <div class="hw-wide-video">
              <video id="hover-preview-video" src="${node.video.src}" poster="${node.video.poster}" muted autoplay loop playsinline disablepictureinpicture></video>
              <span class="hw-muted-badge">без звука · ${node.video.duration}</span>
            </div>
            <div class="hw-eyebrow"><span>${node.category}</span><span>${node.year}</span></div>
            <h2 class="hw-title">${node.title}</h2>
            <p class="hw-subtitle">${node.subtitle}</p>
            <p class="hw-summary">${node.summary}</p>
            <div class="hw-tags">${tagsHtml}</div>
            <button class="hw-cta" type="button" id="hw-open-case">
              <span>Открыть запись 40 с и симулятор КП</span><span aria-hidden="true">→</span>
            </button>
          </div>
        `;
        enforceSilentVideo(document.getElementById("hover-preview-video"));
      } else if (node.type === "defect-inspector") {
        const photosHtml = (node.inspections || [])
          .map((ins) => `<div class="hw-defect-thumb" title="${ins.unit}"><img src="${ins.photo}" alt="${ins.unit}" /></div>`)
          .join("");

        hoverContent.innerHTML = `
          <div class="hw-ready">
            <div class="hw-rop-visual">
              <img src="${node.thumb}" alt="${node.title}" />
              <span class="hw-muted-badge">Vision AI · 214-ФЗ</span>
            </div>
            <div class="hw-info">
              <div class="hw-eyebrow"><span>${node.category}</span><span>${node.year}</span></div>
              <h2 class="hw-title">${node.title}</h2>
              <p class="hw-subtitle">${node.subtitle}</p>
              <div class="hw-thumbs-label">Примеры осмотра (${node.inspections.length} квартиры)</div>
              <div class="hw-defect-thumbs">${photosHtml}</div>
              <div class="hw-tags">${tagsHtml}</div>
              <button class="hw-cta" type="button" id="hw-open-case">
                <span>Открыть Vision-инспектор и ведомость</span><span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        `;
      } else if (node.type === "market-radar") {
        const compRowsHtml = (node.competitors || [])
          .map(
            (c) => `
              <div class="hw-score-row">
                <div class="hw-score-row__meta">
                  <div class="hw-score-row__name">${c.name}</div>
                  <div class="hw-score-row__note">${c.alert}</div>
                </div>
                <span class="score-pill score-pill--${c.deltaTone}">${c.deltaPct}</span>
              </div>
            `
          )
          .join("");

        hoverContent.innerHTML = `
          <div class="hw-ready">
            <div class="hw-rop-visual">
              <img src="${node.thumb}" alt="${node.title}" />
              <span class="hw-muted-badge">4 ЖК · Battlecards</span>
            </div>
            <div class="hw-info">
              <div class="hw-eyebrow"><span>${node.category}</span><span>${node.year}</span></div>
              <h2 class="hw-title">${node.title}</h2>
              <p class="hw-subtitle">${node.subtitle}</p>
              <div class="hw-rop-scores">${compRowsHtml}</div>
              <div class="hw-tags">${tagsHtml}</div>
              <button class="hw-cta" type="button" id="hw-open-case">
                <span>Открыть радар цен и Battlecards</span><span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        `;
      }

      const openBtn = document.getElementById("hw-open-case");
      if (openBtn) {
        openBtn.addEventListener("click", () => {
          hideHoverWindowImmediate();
          openCaseModal(node);
        });
      }
    }

    hoverWindow.classList.add("hover-window--visible");
    hoverWindow.setAttribute("aria-hidden", "false");
    positionHoverWindow(anchorEl);
  }

  function scheduleHideHoverWindow() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideHoverWindowImmediate, 240);
  }

  function hideHoverWindowImmediate() {
    clearTimeout(hideTimer);
    const v = hoverContent.querySelector("video");
    if (v) v.pause();
    hoverWindow.classList.remove("hover-window--visible");
    hoverWindow.setAttribute("aria-hidden", "true");
    activeNodeId = null;
    setTreeFocus(null);
  }

  hoverWindow.addEventListener("mouseenter", () => clearTimeout(hideTimer));
  hoverWindow.addEventListener("mouseleave", scheduleHideHoverWindow);

  // --- Модальные окна всех 5 проектов ---
  function openCaseModal(node) {
    if (node.type === "rop-audit") return openRopCaseModal(node);
    if (node.type === "kp-bot") return openKpBotCaseModal(node);
    if (node.type === "defect-inspector") return openDefectInspectorModal(node);
    if (node.type === "market-radar") return openMarketRadarModal(node);
    return openMediaCampaignModal(node);
  }

  function showModalShell() {
    caseModal.classList.add("case-modal--open");
    caseModal.setAttribute("aria-hidden", "false");
  }

  function closeCaseModal() {
    const v = caseModalBody.querySelector("video");
    if (v) v.pause();
    const a = caseModalBody.querySelector("audio");
    if (a) a.pause();
    caseModal.classList.remove("case-modal--open");
    caseModal.setAttribute("aria-hidden", "true");
  }

  function openMediaCampaignModal(node) {
    const tagsHtml = (node.tags || []).map((t) => `<span class="tag-chip">${t}</span>`).join("");
    const pipelineHtml = (node.pipeline || [])
      .map((line, i) => `<li><span class="pipeline-num">0${i + 1}</span><span>${line}</span></li>`)
      .join("");
    const galleryHtml = (node.images || [])
      .map(
        (img, i) => `
          <figure class="gallery-card" data-gallery-idx="${i}" tabindex="0" role="button" aria-label="Увеличить: ${img.title}">
            <img src="${img.src}" alt="${img.title}" />
            <figcaption>
              <div class="gallery-card__title">${img.title}</div>
              <div class="gallery-card__cap">${img.caption}</div>
            </figcaption>
          </figure>
        `
      )
      .join("");

    caseModalBody.innerHTML = `
      <div class="modal-hero">
        <div class="modal-video-card">
          <video id="modal-case-video" src="${node.video.src}" poster="${node.video.poster}" muted autoplay loop playsinline disablepictureinpicture></video>
          <div class="modal-video-controls">
            <span>${node.video.caption}</span>
            <button type="button" class="video-toggle-btn" id="modal-video-toggle">Пауза</button>
          </div>
        </div>
        <div>
          <div class="modal-kicker">${node.category} · ${node.year}</div>
          <h2 class="modal-title">${node.title}</h2>
          <p class="modal-subtitle">${node.subtitle}</p>
          <p class="modal-summary">${node.summary}</p>
          <div class="hw-tags">${tagsHtml}</div>
          <div class="pipeline-box">
            <h3 class="pipeline-box__title">Как удерживался единый стиль между кадрами</h3>
            <ul class="pipeline-list">${pipelineHtml}</ul>
          </div>
        </div>
      </div>
      <section class="modal-gallery-section">
        <div class="modal-gallery-head">
          <h3>Серия кадров (${node.images.length})</h3>
          <span>Нажмите на любой кадр для полноэкранного просмотра</span>
        </div>
        <div class="modal-gallery-grid">${galleryHtml}</div>
      </section>
    `;

    const modalVideo = document.getElementById("modal-case-video");
    const toggleBtn = document.getElementById("modal-video-toggle");
    enforceSilentVideo(modalVideo);
    if (toggleBtn && modalVideo) {
      toggleBtn.addEventListener("click", () => {
        if (modalVideo.paused) { enforceSilentVideo(modalVideo); toggleBtn.textContent = "Пауза"; }
        else { modalVideo.pause(); toggleBtn.textContent = "Воспроизвести"; }
      });
    }
    caseModalBody.querySelectorAll(".gallery-card").forEach((card) => {
      const openImg = () => openLightbox(node.images, Number(card.dataset.galleryIdx || 0));
      card.addEventListener("click", openImg);
      card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openImg(); } });
    });
    showModalShell();
  }

  function openRopCaseModal(node) {
    let selectedIdx = 0;
    function renderRopContent(flashCrm) {
      const call = node.calls[selectedIdx];
      const tabsHtml = node.calls.map((c, i) => `<button type="button" class="rop-tab${i === selectedIdx ? " rop-tab--active" : ""}" data-call-idx="${i}"><span>${c.shortLabel}</span><span class="score-pill score-pill--${c.scoreTone}">${c.score}/100</span></button>`).join("");
      const transcriptHtml = call.transcript.map((t, idx) => `<button type="button" class="turn-item" data-turn-idx="${idx}" data-start-sec="${t.startSec}"><div class="turn-item__meta"><span class="turn-role ${t.role === "Менеджер" ? "turn-role--manager" : "turn-role--client"}">${t.role} · ${t.speaker}</span><span class="turn-time">${t.time}</span></div><div class="turn-text">${t.text}</div></button>`).join("");
      const statusIcon = { pass: "✓", partial: "!", fail: "✕" };
      const checklistHtml = call.checklist.map((item) => `<div class="check-row check-row--${item.status}"><div class="check-icon">${statusIcon[item.status] || "•"}</div><div><div class="check-name">${item.criterion}</div><div class="check-quote">${item.quote}</div><div class="check-comment">${item.comment}</div></div></div>`).join("");
      const crmRowsHtml = node.calls.map((c, i) => {
        const r = c.crm;
        const isAct = i === selectedIdx;
        return `<tr class="${isAct ? "crm-row--active" : ""}${isAct && flashCrm ? " crm-row--flash" : ""}"><td><strong>${r.client}</strong></td><td>${r.manager}</td><td>${r.unit}</td><td class="${r.budget.includes("Не выявлен") ? "crm-missing" : ""}">${r.budget}</td><td class="${r.financing.includes("не отработано") ? "crm-missing" : ""}">${r.financing}</td><td class="${r.visit.includes("Не ") ? "crm-missing" : ""}">${r.visit}</td><td>${r.temp}</td><td><span class="score-pill score-pill--${c.scoreTone}">${r.score}</span></td><td>${r.nextStep}</td></tr>`;
      }).join("");
      const pipelineHtml = (node.pipeline || []).map((line, i) => `<li><span class="pipeline-num">0${i + 1}</span><span>${line}</span></li>`).join("");

      caseModalBody.innerHTML = `
        <div class="rop-header">
          <div><div class="modal-kicker">${node.category} · ${node.year}</div><h2 class="modal-title">${node.title}</h2><p class="modal-subtitle" style="margin-bottom:0">${node.subtitle}</p></div>
          <div class="hw-tags" style="margin-bottom:0">${(node.tags || []).map((t) => `<span class="tag-chip">${t}</span>`).join("")}</div>
        </div>
        <div class="rop-controls-bar">
          <div class="rop-tabs">${tabsHtml}</div>
          <div class="rop-actions">
            <button type="button" class="rop-btn" id="rop-simulate-btn">▶ Прогнать разбор ИИ</button>
            <a class="rop-btn rop-btn--ghost" href="${node.csvHref}" download="crm_leads.csv">↓ Скачать CRM (.csv)</a>
            <button type="button" class="rop-btn rop-btn--ghost" id="rop-code-toggle">&lt;/&gt; Gemini API</button>
          </div>
        </div>
        <div class="rop-progress-banner" id="rop-progress-banner"></div>
        <pre class="rop-code-box" id="rop-code-box">${node.scriptSnippet.replace(/</g, "&lt;")}</pre>
        <div class="rop-grid">
          <div class="rop-card">
            <div class="rop-card__head"><h3 class="rop-card__title">Запись и расшифровка (${call.duration})</h3><span class="tag-chip">Клик по реплике = переход</span></div>
            <audio class="rop-audio-player" id="rop-audio-el" controls preload="metadata" src="${call.audioSrc}"></audio>
            <div class="transcript-list">${transcriptHtml}</div>
          </div>
          <div class="rop-card">
            <div class="rop-card__head"><h3 class="rop-card__title">Чек-лист и разбор РОПа</h3><span class="score-pill score-pill--${call.scoreTone}">Оценка: ${call.score} / 100</span></div>
            <p class="modal-summary" style="font-size:12.5px;margin-bottom:12px">${call.summary}</p>
            <div class="checklist-items">${checklistHtml}</div>
            <div class="rop-coaching"><div class="rop-coaching__label">Рекомендация менеджеру</div><p class="rop-coaching__text">${call.coachingTip}</p></div>
          </div>
        </div>
        <section class="crm-section">
          <div class="modal-gallery-head" style="margin-bottom:12px"><h3>Автоматическое заполнение CRM</h3><span>Карточка клиента раскладывается по колонкам автоматически после разбора звонка</span></div>
          <div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>Клиент</th><th>Менеджер</th><th>Запрос</th><th>Бюджет</th><th>Финансирование</th><th>Визит в офис</th><th>Лид</th><th>Оценка</th><th>Следующий шаг</th></tr></thead><tbody>${crmRowsHtml}</tbody></table></div>
          <div class="pipeline-box" style="margin-top:18px"><h3 class="pipeline-box__title">Архитектура пайплайна (Gemini Audio -> CRM)</h3><ul class="pipeline-list">${pipelineHtml}</ul></div>
        </section>
      `;

      caseModalBody.querySelectorAll(".rop-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const prevAudio = document.getElementById("rop-audio-el");
          if (prevAudio) prevAudio.pause();
          selectedIdx = Number(tab.dataset.callIdx || 0);
          renderRopContent(false);
        });
      });

      const audioEl = document.getElementById("rop-audio-el");
      const turnEls = Array.from(caseModalBody.querySelectorAll(".turn-item"));
      turnEls.forEach((btn) => btn.addEventListener("click", () => { if (!audioEl) return; audioEl.currentTime = Number(btn.dataset.startSec || 0); audioEl.play().catch(() => {}); }));
      if (audioEl) {
        audioEl.addEventListener("timeupdate", () => {
          const t = audioEl.currentTime;
          let activeTurn = -1;
          for (let i = 0; i < call.transcript.length; i++) if (t >= call.transcript[i].startSec - 0.15) activeTurn = i;
          turnEls.forEach((el, idx) => el.classList.toggle("turn-item--active", idx === activeTurn));
        });
      }
      const codeToggle = document.getElementById("rop-code-toggle");
      const codeBox = document.getElementById("rop-code-box");
      if (codeToggle && codeBox) codeToggle.addEventListener("click", () => codeBox.classList.toggle("rop-code-box--open"));
      const simBtn = document.getElementById("rop-simulate-btn");
      const banner = document.getElementById("rop-progress-banner");
      if (simBtn && banner) {
        simBtn.addEventListener("click", () => {
          simBtn.disabled = true;
          banner.classList.add("rop-progress-banner--visible");
          banner.textContent = "Шаг 1/3 · Загрузка аудио в Gemini API и расшифровка по спикерам...";
          setTimeout(() => { banner.textContent = "Шаг 2/3 · Проверка по чек-листу РОПа..."; }, 550);
          setTimeout(() => { banner.textContent = "Шаг 3/3 · Извлечение фактов и запись карточки клиента в CRM..."; }, 1100);
          setTimeout(() => {
            renderRopContent(true);
            const b2 = document.getElementById("rop-progress-banner");
            if (b2) { b2.classList.add("rop-progress-banner--visible"); b2.textContent = `Готово · Оценка ${call.score}/100, карточка обновлена в CRM.`; }
          }, 1600);
        });
      }
    }
    renderRopContent(false);
    showModalShell();
  }

  function openKpBotCaseModal(node) {
    let activeTab = "video";
    let currentNote = node.presets[0].note;

    const calcPay6 = (price) => {
      const loan = price * 0.8;
      const r = 0.06 / 12;
      const n = 360;
      return Math.round(((loan * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1)) / 100) * 100;
    };
    const fmtRub = (v) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " ₽";
    const fmtMln = (v) => (v / 1000000).toFixed(2).replace(".", ",") + " млн ₽";

    function parseAndMatch(noteText) {
      const lower = (noteText || "").toLowerCase();
      let maxBudget = null;
      const m = lower.match(/(\d+(?:[.,]\d+)?)\s*млн/);
      if (m) maxBudget = Math.round(parseFloat(m[1].replace(",", ".")) * 1000000);
      const wantsKitchen = /кухн|гостин/.test(lower);
      const wantsQuiet = /тих|двор|парк|реб[её]н|семь/.test(lower);
      const wantsFamily = /семь|реб[её]н|детск/.test(lower);
      const wantsInvest = /инвест|сдач|аренд|студи/.test(lower);
      const wantsTerrace = /террас|видов|высокий|последн/.test(lower);
      const wantsMortgage = /ипотек|семейн/.test(lower);

      const filters = [];
      if (maxBudget) filters.push(`Бюджет ≤ ${fmtMln(maxBudget)}`);
      if (wantsKitchen) filters.push("Кухня-гостиная ≥ 18,5 м²");
      if (wantsQuiet) filters.push("Тихий двор / парк");
      if (wantsMortgage) filters.push("Семейная ипотека 6%");
      if (wantsInvest) filters.push("Под аренду / ликвидность");
      if (wantsTerrace) filters.push("Видовой этаж / терраса");
      if (!filters.length) filters.push("Подбор лучших лотов");

      const scored = node.apartments
        .map((apt) => {
          if (maxBudget && apt.price > maxBudget * 1.03) return { apt, score: -1 };
          let s = 10;
          if (wantsQuiet && apt.quiet) s += 40;
          if (wantsKitchen && apt.kitchen >= 18.5) s += 35;
          if (wantsFamily && /Евро-2|2-комн|Евро-3/.test(apt.rooms)) s += 25;
          if (wantsInvest && /Студия|1-комн/.test(apt.rooms)) s += 35;
          if (wantsTerrace && /террас|Парк|7\/7/.test(apt.highlight + " " + apt.floor + " " + apt.view)) s += 35;
          if (wantsMortgage && apt.mortgage6) s += 10;
          return { apt, score: s };
        })
        .filter((x) => x.score >= 0)
        .sort((a, b) => b.score - a.score || a.apt.price - b.apt.price);

      return { filters, matched: scored.slice(0, 3).map((x) => x.apt), topIds: new Set(scored.slice(0, 3).map((x) => x.apt.id)), wantsMortgage };
    }

    function renderKpModal() {
      const res = parseAndMatch(currentNote);
      const pipelineHtml = (node.pipeline || []).map((line, i) => `<li><span class="pipeline-num">0${i + 1}</span><span>${line}</span></li>`).join("");

      let mainAreaHtml = "";
      if (activeTab === "video") {
        mainAreaHtml = `
          <div class="kp-video-stage">
            <video id="kp-demo-video" src="${node.video.src}" poster="${node.video.poster}" muted autoplay loop playsinline disablepictureinpicture></video>
            <div class="kp-video-bar">
              <span>${node.video.caption}</span>
              <div style="display:flex;gap:8px">
                <button type="button" class="video-toggle-btn" id="kp-video-toggle">Пауза</button>
                <button type="button" class="video-toggle-btn" id="kp-video-restart">Сначала</button>
              </div>
            </div>
          </div>
        `;
      } else {
        const presetsHtml = node.presets.map((p, idx) => `<button type="button" class="kp-preset-btn${p.note === currentNote ? " kp-preset-btn--active" : ""}" data-preset-idx="${idx}">${p.label}</button>`).join("");
        const lotsHtml = res.matched.length
          ? res.matched.map((lot, i) => `<div class="kp-lot-item"><div class="kp-lot-item__head"><span>${i + 1}. Лот №${lot.id} · ${lot.rooms} · ${lot.area} м² (${lot.floor} эт.)</span><span class="kp-lot-item__price">${fmtMln(lot.price)}</span></div><div class="kp-lot-item__meta">Кухня-гостиная ${lot.kitchen} м² · Вид: ${lot.view} · ${res.wantsMortgage ? `Семейная ипотека 6% (ПВ 20%): ~${fmtRub(calcPay6(lot.price))}/мес` : `Рассрочка 0% / ипотека от ~${fmtRub(calcPay6(lot.price))}/мес`}</div><div class="kp-lot-item__arg">✓ ${lot.highlight}</div></div>`).join("")
          : `<div class="kp-lot-item">Подходящих лотов в этом бюджете нет — попробуйте увеличить сумму.</div>`;

        const sheetRowsHtml = node.apartments.map((apt) => {
          const isMatch = res.topIds.has(apt.id);
          return `<tr class="${isMatch ? "sheet-row--match" : "sheet-row--dim"}"><td><strong>#${apt.id}</strong></td><td>${apt.rooms}</td><td>${apt.area} м²</td><td>${apt.kitchen} м²</td><td>${apt.view}</td><td>${fmtMln(apt.price)}</td><td>${isMatch ? '<span class="score-pill score-pill--pass">✓ В КП</span>' : "—"}</td></tr>`;
        }).join("");

        mainAreaHtml = `
          <div class="kp-sim-wrap">
            <div class="rop-card">
              <div class="rop-card__head"><h3 class="rop-card__title">Telegram · @AlvaSalesKP_bot</h3><button type="button" class="rop-btn rop-btn--ghost" id="kp-copy-btn" style="padding:5px 10px;font-size:11px">Скопировать КП</button></div>
              <div class="kp-presets">${presetsHtml}</div>
              <div class="kp-input-row"><input type="text" class="kp-input" id="kp-note-input" value="${currentNote.replace(/"/g, "&quot;")}" /><button type="button" class="rop-btn" id="kp-run-btn">Собрать КП</button></div>
              <div class="kp-output-card"><div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:var(--accent)">Персональное КП · подобрано ${res.matched.length} лота из ${node.apartments.length}</div>${lotsHtml}</div>
            </div>
            <div class="rop-card">
              <div class="rop-card__head"><h3 class="rop-card__title">Google Sheets · База квартир (${node.apartments.length})</h3><span class="tag-chip">Живая фильтрация</span></div>
              <div class="kp-filters-row">${res.filters.map((f) => `<span class="kp-filter-pill">${f}</span>`).join("")}</div>
              <div style="overflow-x:auto"><table class="sheet-mini-table"><thead><tr><th>Лот</th><th>Тип</th><th>Площадь</th><th>Кухня</th><th>Вид</th><th>Цена</th><th>Статус</th></tr></thead><tbody>${sheetRowsHtml}</tbody></table></div>
            </div>
          </div>
        `;
      }

      caseModalBody.innerHTML = `
        <div class="rop-header">
          <div><div class="modal-kicker">${node.category} · ${node.year}</div><h2 class="modal-title">${node.title}</h2><p class="modal-subtitle" style="margin-bottom:0">${node.subtitle}</p></div>
          <div class="hw-tags" style="margin-bottom:0">${(node.tags || []).map((t) => `<span class="tag-chip">${t}</span>`).join("")}</div>
        </div>
        <div class="rop-controls-bar">
          <div class="rop-tabs">
            <button type="button" class="rop-tab${activeTab === "video" ? " rop-tab--active" : ""}" data-kp-tab="video">▶ Запись экрана (40 сек)</button>
            <button type="button" class="rop-tab${activeTab === "sim" ? " rop-tab--active" : ""}" data-kp-tab="sim">⚡ Интерактивный симулятор КП</button>
          </div>
          <div class="rop-actions">
            <a class="rop-btn rop-btn--ghost" href="${node.csvHref}" download="apartments_db.csv">↓ База квартир (.csv)</a>
            <button type="button" class="rop-btn rop-btn--ghost" id="kp-code-toggle">&lt;/&gt; Код bot.py</button>
          </div>
        </div>
        <pre class="rop-code-box" id="kp-code-box">${node.scriptSnippet.replace(/</g, "&lt;")}</pre>
        ${mainAreaHtml}
        <div class="pipeline-box" style="margin-top:20px"><h3 class="pipeline-box__title">Как устроена связка Telegram + LLM + Google Sheets</h3><ul class="pipeline-list">${pipelineHtml}</ul></div>
      `;

      caseModalBody.querySelectorAll("[data-kp-tab]").forEach((btn) => btn.addEventListener("click", () => {
        const pv = document.getElementById("kp-demo-video"); if (pv) pv.pause();
        activeTab = btn.dataset.kpTab; renderKpModal();
      }));
      const codeToggle = document.getElementById("kp-code-toggle");
      const codeBox = document.getElementById("kp-code-box");
      if (codeToggle && codeBox) codeToggle.addEventListener("click", () => codeBox.classList.toggle("rop-code-box--open"));

      if (activeTab === "video") {
        const vid = document.getElementById("kp-demo-video");
        enforceSilentVideo(vid);
        const toggleBtn = document.getElementById("kp-video-toggle");
        const restartBtn = document.getElementById("kp-video-restart");
        if (toggleBtn && vid) toggleBtn.addEventListener("click", () => { if (vid.paused) { enforceSilentVideo(vid); toggleBtn.textContent = "Пауза"; } else { vid.pause(); toggleBtn.textContent = "Воспроизвести"; } });
        if (restartBtn && vid) restartBtn.addEventListener("click", () => { vid.currentTime = 0; enforceSilentVideo(vid); if (toggleBtn) toggleBtn.textContent = "Пауза"; });
      } else {
        const inputEl = document.getElementById("kp-note-input");
        const runBtn = document.getElementById("kp-run-btn");
        const applyNote = () => { if (!inputEl) return; currentNote = inputEl.value.trim() || node.presets[0].note; renderKpModal(); };
        if (runBtn) runBtn.addEventListener("click", applyNote);
        if (inputEl) inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") applyNote(); });
        caseModalBody.querySelectorAll("[data-preset-idx]").forEach((pBtn) => pBtn.addEventListener("click", () => { currentNote = node.presets[Number(pBtn.dataset.presetIdx)].note; renderKpModal(); }));
        const copyBtn = document.getElementById("kp-copy-btn");
        if (copyBtn) copyBtn.addEventListener("click", () => {
          const plain = res.matched.map((l, i) => `${i + 1}. Лот №${l.id} (${l.rooms}, ${l.area} м²) — ${fmtMln(l.price)}. ${l.highlight}`).join("\n");
          if (navigator.clipboard) navigator.clipboard.writeText(plain).catch(() => {});
          copyBtn.textContent = "✓ Скопировано";
          setTimeout(() => { copyBtn.textContent = "Скопировать КП"; }, 1600);
        });
      }
    }
    renderKpModal();
    showModalShell();
  }

  function openDefectInspectorModal(node) {
    let selectedIdx = 0;
    let showBoxes = true;
    function renderDefectModal(runScan) {
      const ins = node.inspections[selectedIdx];
      const kpiHtml = (node.metrics || []).map((m) => `<div class="defect-kpi"><div class="defect-kpi__val">${m.value}</div><div class="defect-kpi__lbl">${m.label}</div></div>`).join("");
      const tabsHtml = node.inspections.map((item, i) => `<button type="button" class="rop-tab${i === selectedIdx ? " rop-tab--active" : ""}" data-def-idx="${i}"><span>${item.shortTab}</span><span class="score-pill score-pill--${item.severityTone}">${item.severity}</span></button>`).join("");
      const boxesHtml = showBoxes ? (ins.boxes || []).map((b) => `<div class="defect-bbox${ins.severityTone === "fail" ? " defect-bbox--fail" : ""}" style="left:${b.left}%;top:${b.top}%;width:${b.width}%;height:${b.height}%"><span class="defect-bbox__tag">${b.label}</span></div>`).join("") : "";
      const registerRowsHtml = node.inspections.map((item, i) => {
        const act = i === selectedIdx;
        return `<tr class="${act ? "crm-row--active" : ""}${act && runScan ? " crm-row--flash" : ""}"><td><strong>${item.unit}</strong></td><td>${item.category}</td><td>${item.title}</td><td>${item.norm}</td><td><span class="score-pill score-pill--${item.severityTone}">${item.severity}</span></td><td class="${item.blocksHandover ? "crm-missing" : ""}">${item.blocksHandover ? "Да (стоп)" : "Нет"}</td><td>${item.contractor}</td><td>${item.slaHours} ч</td></tr>`;
      }).join("");
      const pipelineHtml = (node.pipeline || []).map((line, i) => `<li><span class="pipeline-num">0${i + 1}</span><span>${line}</span></li>`).join("");

      caseModalBody.innerHTML = `
        <div class="rop-header">
          <div><div class="modal-kicker">${node.category} · ${node.year}</div><h2 class="modal-title">${node.title}</h2><p class="modal-subtitle" style="margin-bottom:0">${node.subtitle}</p></div>
          <div class="hw-tags" style="margin-bottom:0">${(node.tags || []).map((t) => `<span class="tag-chip">${t}</span>`).join("")}</div>
        </div>
        <div class="defect-kpi-strip">${kpiHtml}</div>
        <div class="rop-controls-bar">
          <div class="rop-tabs">${tabsHtml}</div>
          <div class="rop-actions">
            <button type="button" class="rop-btn" id="def-scan-btn">▶ Сканировать фото ИИ</button>
            <button type="button" class="rop-btn rop-btn--ghost" id="def-bbox-toggle">${showBoxes ? "✓ Vision-разметка" : "Показать разметку"}</button>
            <a class="rop-btn rop-btn--ghost" href="${node.csvHref}" download="defects_register.csv">↓ Ведомость (.csv)</a>
            <button type="button" class="rop-btn rop-btn--ghost" id="def-code-toggle">&lt;/&gt; Vision API</button>
          </div>
        </div>
        <div class="rop-progress-banner" id="def-progress-banner"></div>
        <pre class="rop-code-box" id="def-code-box">${node.scriptSnippet.replace(/</g, "&lt;")}</pre>
        <div class="rop-grid">
          <div class="rop-card">
            <div class="rop-card__head"><h3 class="rop-card__title">Фото осмотра · ${ins.unit}</h3><span class="tag-chip">Клик = увеличить</span></div>
            <div class="defect-photo-stage" id="def-photo-stage"><img src="${ins.photo}" alt="${ins.title}" />${boxesHtml}<div class="defect-scan-line${runScan ? " defect-scan-line--run" : ""}"></div></div>
            <p class="modal-summary" style="font-size:12px;margin:10px 0 0;color:var(--text-muted)"><strong>Визуальный факт:</strong> ${ins.evidence}</p>
          </div>
          <div class="rop-card">
            <div class="rop-card__head"><h3 class="rop-card__title">Заключение и авто-наряд подрядчику</h3><span class="score-pill score-pill--${ins.severityTone}">${ins.severity}</span></div>
            <h4 style="margin:0 0 12px;font-size:15px;line-height:1.35;color:var(--text)">${ins.title}</h4>
            <div class="defect-meta-grid">
              <div class="defect-meta-cell"><div class="defect-meta-cell__k">Норматив</div><div class="defect-meta-cell__v">${ins.norm}</div></div>
              <div class="defect-meta-cell"><div class="defect-meta-cell__k">Выдача ключей (214-ФЗ)</div><div class="defect-meta-cell__v" style="${ins.blocksHandover ? "color:#f0a49d" : "color:#b7d8b8"}">${ins.blocksHandover ? "Блокирует передачу" : "Не блокирует передачу"}</div></div>
              <div class="defect-meta-cell"><div class="defect-meta-cell__k">Назначенный подрядчик</div><div class="defect-meta-cell__v">${ins.contractor}</div></div>
              <div class="defect-meta-cell"><div class="defect-meta-cell__k">Срок устранения (SLA)</div><div class="defect-meta-cell__v">${ins.slaHours} ч (оценка работ ~${ins.reworkHours})</div></div>
            </div>
            <div class="rop-coaching"><div class="rop-coaching__label">Автоматический наряд-задание подрядчику</div><p class="rop-coaching__text">${ins.remediation}</p></div>
            <div style="margin-top:12px;display:flex;justify-content:flex-end"><button type="button" class="rop-btn" id="def-copy-order">Скопировать наряд для подрядчика</button></div>
          </div>
        </div>
        <section class="crm-section">
          <div class="modal-gallery-head" style="margin-bottom:12px"><h3>Дефектная ведомость и очередь подрядчиков</h3><span>Автоматическая сводка по осмотренным квартирам перед выдачей ключей</span></div>
          <div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>Квартира</th><th>Категория</th><th>Зафиксированный дефект</th><th>Норматив</th><th>Статус</th><th>Стоп ключей</th><th>Подрядчик</th><th>SLA</th></tr></thead><tbody>${registerRowsHtml}</tbody></table></div>
          <div class="pipeline-box" style="margin-top:18px"><h3 class="pipeline-box__title">Архитектура (Фото -> СП/ГОСТ -> Подрядчик)</h3><ul class="pipeline-list">${pipelineHtml}</ul></div>
        </section>
      `;

      caseModalBody.querySelectorAll("[data-def-idx]").forEach((tab) => tab.addEventListener("click", () => { selectedIdx = Number(tab.dataset.defIdx || 0); renderDefectModal(false); }));
      const bboxToggle = document.getElementById("def-bbox-toggle");
      if (bboxToggle) bboxToggle.addEventListener("click", () => { showBoxes = !showBoxes; renderDefectModal(false); });
      const codeToggle = document.getElementById("def-code-toggle");
      const codeBox = document.getElementById("def-code-box");
      if (codeToggle && codeBox) codeToggle.addEventListener("click", () => codeBox.classList.toggle("rop-code-box--open"));
      const photoStage = document.getElementById("def-photo-stage");
      if (photoStage) photoStage.addEventListener("click", () => openLightbox(node.inspections.map((x) => ({ src: x.photo, title: `${x.unit} · ${x.category}`, caption: `${x.title} (${x.norm})` })), selectedIdx));
      const copyOrderBtn = document.getElementById("def-copy-order");
      if (copyOrderBtn) copyOrderBtn.addEventListener("click", () => {
        const text = `НАРЯД-ЗАДАНИЕ · ${ins.unit}\nПодрядчик: ${ins.contractor} (SLA ${ins.slaHours} ч)\nДефект: ${ins.title} (${ins.norm})\nРаботы: ${ins.remediation}`;
        if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
        copyOrderBtn.textContent = "✓ Наряд скопирован";
        setTimeout(() => { copyOrderBtn.textContent = "Скопировать наряд для подрядчика"; }, 1600);
      });
      const scanBtn = document.getElementById("def-scan-btn");
      if (scanBtn) scanBtn.addEventListener("click", () => {
        showBoxes = true; renderDefectModal(true);
        const b = document.getElementById("def-progress-banner");
        if (b) { b.classList.add("rop-progress-banner--visible"); b.textContent = `Vision AI · Обнаружен дефект (${ins.norm}) -> назначен подрядчик ${ins.contractor}, SLA ${ins.slaHours} ч.`; }
      });
    }
    renderDefectModal(false);
    showModalShell();
  }

  function openMarketRadarModal(node) {
    let selectedIdx = 0;
    const fmtNum = (n) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    function renderRadar() {
      const comp = node.competitors[selectedIdx];
      const maxPrice = Math.max(node.benchmark.priceM2, ...node.competitors.map((c) => c.priceM2)) * 1.05;
      const kpiHtml = (node.metrics || []).map((m) => `<div class="defect-kpi"><div class="defect-kpi__val">${m.value}</div><div class="defect-kpi__lbl">${m.label}</div></div>`).join("");
      const tabsHtml = node.competitors.map((c, i) => `<button type="button" class="rop-tab${i === selectedIdx ? " rop-tab--active" : ""}" data-comp-idx="${i}"><span>${c.name}</span><span class="score-pill score-pill--${c.deltaTone}">${c.deltaPct}</span></button>`).join("");
      const barsData = [
        { name: node.benchmark.name, price: node.benchmark.priceM2, sub: node.benchmark.floors, isAlva: true, isActive: false },
        ...node.competitors.map((c, i) => ({ name: c.name, price: c.priceM2, sub: `${c.floors} · ${c.deltaPct}`, isAlva: false, isActive: i === selectedIdx }))
      ];
      const barsHtml = barsData.map((b) => {
        const pct = Math.round((b.price / maxPrice) * 100);
        const cls = b.isAlva ? "radar-bar-fill--alva" : b.isActive ? "radar-bar-fill--active" : "";
        return `<div class="radar-bar-item"><div class="radar-bar-item__head"><span style="${b.isAlva || b.isActive ? "color:var(--text);font-weight:600" : "color:var(--text-muted)"}">${b.name}</span><span style="color:${b.isAlva ? "var(--accent-bright)" : "var(--text-muted)"}">${fmtNum(b.price)} ₽/м² (${b.sub})</span></div><div class="radar-bar-track"><div class="radar-bar-fill ${cls}" style="width:${pct}%"></div></div></div>`;
      }).join("");
      const tableRowsHtml = [
        `<tr class="crm-row--active"><td><strong>${node.benchmark.name}</strong></td><td><strong>${fmtNum(node.benchmark.priceM2)} ₽</strong></td><td><span class="score-pill score-pill--warn">База</span></td><td>${node.benchmark.floors}</td><td>${node.benchmark.yard}</td><td>${node.benchmark.promo}</td></tr>`,
        ...node.competitors.map((c, i) => `<tr class="${i === selectedIdx ? "crm-row--active" : ""}"><td><strong>${c.name}</strong></td><td>${fmtNum(c.priceM2)} ₽</td><td><span class="score-pill score-pill--${c.deltaTone}">${c.deltaPct}</span></td><td>${c.floors}</td><td>${c.yard}</td><td>${c.activePromo}</td></tr>`)
      ].join("");
      const pipelineHtml = (node.pipeline || []).map((line, i) => `<li><span class="pipeline-num">0${i + 1}</span><span>${line}</span></li>`).join("");

      caseModalBody.innerHTML = `
        <div class="rop-header">
          <div><div class="modal-kicker">${node.category} · ${node.year}</div><h2 class="modal-title">${node.title}</h2><p class="modal-subtitle" style="margin-bottom:0">${node.subtitle}</p></div>
          <div class="hw-tags" style="margin-bottom:0">${(node.tags || []).map((t) => `<span class="tag-chip">${t}</span>`).join("")}</div>
        </div>
        <div class="defect-kpi-strip">${kpiHtml}</div>
        <div class="rop-controls-bar">
          <div class="rop-tabs">${tabsHtml}</div>
          <div class="rop-actions">
            <a class="rop-btn rop-btn--ghost" href="${node.csvHref}" download="market_snapshot.csv">↓ Сводка рынка (.csv)</a>
            <button type="button" class="rop-btn rop-btn--ghost" id="radar-code-toggle">&lt;/&gt; Код радара</button>
          </div>
        </div>
        <pre class="rop-code-box" id="radar-code-box">${node.scriptSnippet.replace(/</g, "&lt;")}</pre>
        <div class="rop-grid">
          <div class="rop-card">
            <div class="rop-card__head"><h3 class="rop-card__title">Сравнение цены за м² в локации</h3><span class="tag-chip">Срез недели</span></div>
            <div class="radar-bars">${barsHtml}</div>
            <div class="rop-coaching" style="margin-top:16px"><div class="rop-coaching__label">Главный козырь ЖК «АЛЬВА» против ${comp.name}</div><p class="rop-coaching__text">${comp.alvaAdvantage}</p></div>
          </div>
          <div class="rop-card">
            <div class="rop-card__head"><h3 class="rop-card__title">Battlecard · ${comp.name}</h3><span class="score-pill score-pill--${comp.deltaTone}">${comp.deltaPct} к «Альве»</span></div>
            <div class="radar-alert"><strong>Данные среза (Циан / Домклик / наш.дом.рф):</strong> ${comp.alert}</div>
            <div style="font-size:10.5px;letter-spacing:0.1em;text-transform:uppercase;color:var(--text-dim);margin-bottom:6px">
              Ключевые точки сравнения
            </div>
            <ul class="radar-pain-list">${comp.reviewPains.map((p) => `<li>${p}</li>`).join("")}</ul>
            <div class="rop-coaching"><div class="rop-coaching__label">Готовый ответ менеджера на звонке</div><p class="rop-coaching__text">${comp.script}</p></div>
            <div style="margin-top:12px;display:flex;justify-content:flex-end"><button type="button" class="rop-btn" id="radar-copy-script">Скопировать скрипт ответа</button></div>
          </div>
        </div>
        <section class="crm-section">
          <div class="modal-gallery-head" style="margin-bottom:12px"><h3>Сводная матрица конкурентов</h3><span>Еженедельная таблица для коммерческого директора и отдела продаж</span></div>
          <div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>Жилой комплекс</th><th>Цена / м²</th><th>Дельта</th><th>Этажность</th><th>Двор</th><th>Активная акция / условия</th></tr></thead><tbody>${tableRowsHtml}</tbody></table></div>
          <div class="pipeline-box" style="margin-top:18px"><h3 class="pipeline-box__title">Как работает AI-Радар рынка</h3><ul class="pipeline-list">${pipelineHtml}</ul></div>
        </section>
      `;

      caseModalBody.querySelectorAll("[data-comp-idx]").forEach((btn) => btn.addEventListener("click", () => { selectedIdx = Number(btn.dataset.compIdx || 0); renderRadar(); }));
      const codeToggle = document.getElementById("radar-code-toggle");
      const codeBox = document.getElementById("radar-code-box");
      if (codeToggle && codeBox) codeToggle.addEventListener("click", () => codeBox.classList.toggle("rop-code-box--open"));
      const copyBtn = document.getElementById("radar-copy-script");
      if (copyBtn) copyBtn.addEventListener("click", () => {
        if (navigator.clipboard) navigator.clipboard.writeText(comp.script).catch(() => {});
        copyBtn.textContent = "✓ Скрипт скопирован";
        setTimeout(() => { copyBtn.textContent = "Скопировать скрипт ответа"; }, 1600);
      });
    }
    renderRadar();
    showModalShell();
  }

  caseModalClose.addEventListener("click", closeCaseModal);
  caseModalBackdrop.addEventListener("click", closeCaseModal);

  // --- Lightbox ---
  function openLightbox(images, index) {
    currentLightboxImages = images || [];
    currentLightboxIndex = index;
    updateLightbox();
    lightbox.classList.add("lightbox--open");
    lightbox.setAttribute("aria-hidden", "false");
  }
  function updateLightbox() {
    const item = currentLightboxImages[currentLightboxIndex];
    if (!item) return;
    lightboxImg.src = item.src;
    lightboxImg.alt = item.title;
    lightboxCaption.textContent = `${item.title} — ${item.caption}`;
  }
  function closeLightbox() { lightbox.classList.remove("lightbox--open"); lightbox.setAttribute("aria-hidden", "true"); }
  function stepLightbox(dir) {
    if (!currentLightboxImages.length) return;
    currentLightboxIndex = (currentLightboxIndex + dir + currentLightboxImages.length) % currentLightboxImages.length;
    updateLightbox();
  }
  lightboxClose.addEventListener("click", closeLightbox);
  lightboxBackdrop.addEventListener("click", closeLightbox);
  lightboxPrev.addEventListener("click", () => stepLightbox(-1));
  lightboxNext.addEventListener("click", () => stepLightbox(1));

  document.addEventListener("keydown", (e) => {
    if (lightbox.classList.contains("lightbox--open")) {
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowLeft") stepLightbox(-1);
      else if (e.key === "ArrowRight") stepLightbox(1);
    } else if (caseModal.classList.contains("case-modal--open")) {
      if (e.key === "Escape") closeCaseModal();
    } else if (aboutDrawer.classList.contains("about-drawer--open")) {
      if (e.key === "Escape") closeAboutDrawer();
    }
  });

  initDustMotes();
  initMouseParallax();
  renderAboutDrawer();

  // Стартуем прорастание после полной загрузки страницы, чтобы зритель видел рост с самого первого кадра
  if (document.readyState === "complete") {
    setTimeout(renderVerticalTree, 120);
  } else {
    window.addEventListener("load", () => setTimeout(renderVerticalTree, 120), { once: true });
  }
})();
