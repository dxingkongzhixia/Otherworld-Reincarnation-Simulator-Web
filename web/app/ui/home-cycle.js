(function () {
  'use strict';

  function applyIllustrations(home) {
    const illustrations = {
      '.home-title': 'Game_logo.png',
      '#btn-enter': 'IntoLife.png',
      '#btn-strengthen': 'Experience.png',
      '#btn-bond': 'FriendShip.png',
      '#btn-giftcode': 'GiftBtn.png',
    };
    for (const [selector, file] of Object.entries(illustrations)) {
      const target = home.querySelector(selector);
      const picture = new Image();
      picture.alt = '';
      picture.className = 'home-illustration';
      picture.addEventListener('load', () => target.appendChild(picture), { once: true });
      picture.src = 'assets/' + file;
    }
  }

  function mountStarfield(home) {
    const layer = home.querySelector('.stars');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!layer || !context) return;

    const glow = document.createElement('canvas');
    glow.width = glow.height = 48;
    const brush = glow.getContext('2d');
    const gradient = brush.createRadialGradient(24, 24, 0, 24, 24, 24);
    gradient.addColorStop(0, '#d7eeff');
    gradient.addColorStop(.15, '#93c5ff');
    gradient.addColorStop(.36, '#649aff99');
    gradient.addColorStop(1, '#649aff00');
    brush.fillStyle = gradient;
    brush.fillRect(0, 0, 48, 48);

    const stars = Array.from({ length: 160 }, (_, index) => {
      const depth = index % 3;
      return {
        x: Math.random(), y: Math.random(), depth,
        radius: (2 + depth * 2.35) * (.65 + Math.random() * .7),
        phase: Math.random() * Math.PI * 2,
      };
    });
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let clock = 0;
    let lastPaint;
    canvas.setAttribute('aria-hidden', 'true');
    layer.appendChild(canvas);

    function paint(now) {
      frame = window.requestAnimationFrame(paint);
      const elapsed = lastPaint === undefined ? 34 : now - lastPaint;
      if (elapsed < 33) return;
      lastPaint = now;
      clock += Math.min(elapsed, 100) / 1000;
      const { clientWidth: width, clientHeight: height } = layer;
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const count = Math.min(stars.length, Math.round(52 + width * height / 12000));
      const margin = 16;
      const spanX = width + margin * 2;
      const spanY = height + margin * 2;
      for (let i = 0; i < count; i++) {
        const { x, y, depth, radius, phase } = stars[i];
        const speed = 1 + depth * 2.4;
        const left = (x * spanX + clock * speed) % spanX - margin;
        const top = (y * spanY + clock * speed * .42) % spanY - margin;
        context.globalAlpha = .45 + .22 * Math.sin(phase + clock * (.65 + depth * .14));
        context.drawImage(glow, left - radius, top - radius, radius * 2, radius * 2);
      }
      if (!home.classList.contains('has-starfield')) home.classList.add('has-starfield');
    }

    function sync() {
      const enabled = home.classList.contains('active') && !document.hidden && !motion.matches;
      if (enabled && !frame) frame = window.requestAnimationFrame(paint);
      if (!enabled && frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
        lastPaint = undefined;
      }
      if (motion.matches && home.classList.contains('has-starfield')) home.classList.remove('has-starfield');
    }
    new MutationObserver(sync).observe(home, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', sync);
    motion.addEventListener('change', sync);
    sync();
  }

  function mount(home) {
    applyIllustrations(home);
    mountStarfield(home);
    const stage = home.querySelector('.home-orbits');
    const T = window.THREE;
    if (!T || !stage) return;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (_) {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    stage.appendChild(renderer.domElement);

    const scene = new T.Scene();
    const camera = new T.OrthographicCamera();
    camera.position.z = 10;
    const diameter = 6.2;
    const ring = new T.Group();
    ring.rotation.set(.89, -.26, .4);
    scene.add(ring);

    for (const [radius, color, opacity] of [[2.69, 0xad81ff, .63], [2.81, 0xccb7ff, .42], [2.95, 0xe7bc87, .47]]) {
      const vertices = [];
      for (let i = 0; i < 128; i++) {
        const angle = i * Math.PI / 64;
        vertices.push(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
      ring.add(new T.LineLoop(geometry, new T.LineBasicMaterial({ color, transparent: true, opacity })));
    }
    const tickVertices = [];
    for (let i = 0; i < 60; i++) {
      const angle = i * Math.PI / 30;
      const end = i % 5 === 0 ? 3.06 : 2.99;
      tickVertices.push(2.95 * Math.cos(angle), 2.95 * Math.sin(angle), 0, end * Math.cos(angle), end * Math.sin(angle), 0);
    }
    const ticks = new T.BufferGeometry();
    ticks.setAttribute('position', new T.Float32BufferAttribute(tickVertices, 3));
    ring.add(new T.LineSegments(ticks, new T.LineBasicMaterial({ color: 0xe7bc87, transparent: true, opacity: .43 })));

    const fleck = new T.SphereGeometry(.05, 10, 6);
    const sparks = Array.from({ length: 24 }, (_, i) => {
      const spark = new T.Mesh(fleck, new T.MeshBasicMaterial({ color: 0xffe2b9, transparent: true, opacity: 1 - i / 24 }));
      spark.scale.setScalar(1.9 - i / 15);
      ring.add(spark);
      return spark;
    });

    let frame = 0;
    let startedAt = null;
    let lastWidth = 0;
    let lastHeight = 0;
    function render(now) {
      frame = 0;
      if (!home.classList.contains('active')) { startedAt = null; return; }
      if (renderer.getContext().isContextLost()) return;
      const { clientWidth: width, clientHeight: height } = stage;
      if (!width || !height) return;
      if (width !== lastWidth || height !== lastHeight) {
        const unit = diameter / Math.min(width, height);
        camera.left = -width * unit / 2;
        camera.right = width * unit / 2;
        camera.top = height * unit / 2;
        camera.bottom = -height * unit / 2;
        renderer.setSize(width, height, false);
        lastWidth = width;
        lastHeight = height;
      }
      const tracing = home.classList.contains('orbit-tracing');
      startedAt = tracing ? (startedAt ?? now) : null;
      const step = tracing ? Math.min((now - startedAt) / 580, 1) : 0;
      const phase = Math.PI * (.35 + 2 * step);
      camera.zoom = 1 + (tracing ? .065 * Math.sin(Math.PI * step) : 0);
      camera.updateProjectionMatrix();
      sparks.forEach((spark, index) => {
        const angle = phase - index * .023;
        spark.visible = tracing || index < 6;
        spark.position.set(2.81 * Math.cos(angle), 2.81 * Math.sin(angle), 0);
      });
      renderer.render(scene, camera);
      stage.classList.add('has-scene');
      if (tracing && step < 1) refresh();
    }
    function refresh() {
      if (!frame) frame = window.requestAnimationFrame(render);
    }
    new ResizeObserver(refresh).observe(stage);
    new MutationObserver(refresh).observe(home, { attributes: true, attributeFilter: ['class'] });
    renderer.domElement.addEventListener('webglcontextlost', () => stage.classList.remove('has-scene'));
    renderer.domElement.addEventListener('webglcontextrestored', refresh);
    refresh();
  }

  window.IsekaiHomeCycle = { mount };
})();
