/**
 * CHEMIS-TRON 3D MOLECULAR & QUANTUM SIMULATION CANVAS
 * ====================================================
 * High-performance, lightweight vanilla 3D molecular renderer for whatt.io Tron theme.
 * Renders a rotating 3D Benzene resonance core, orbital electron shells, 
 * covalent bond networks, and ambient ionic particles with interactive mouse tilt.
 */

(function() {
  let canvas, ctx;
  let animId = null;
  let isRunning = false;
  let width = 0, height = 0;
  let dpr = 1;

  // 3D Rotation State
  let rotX = 0.25;
  let rotY = 0;
  let targetTiltX = 0;
  let targetTiltY = 0;
  let tiltX = 0;
  let tiltY = 0;

  // Molecular Structure Constants
  const BENZENE_RADIUS = 135;
  const RADIAL_SUBSTITUENTS = 205;
  const ATOM_LABELS = ['-OH', '=O', '-CF3', '-Cl', '-COOH', '-NH2'];

  // Electron Orbits
  const ORBIT_COUNT = 3;
  const ELECTRONS_PER_ORBIT = 2;
  let electronPhase = 0;

  // Background Ionic Particles
  const PARTICLE_COUNT = 55;
  let particles = [];

  function initParticles() {
    particles = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      particles.push({
        x: (Math.random() - 0.5) * 1600,
        y: (Math.random() - 0.5) * 1200,
        z: Math.random() * 800 - 400,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        vz: (Math.random() - 0.5) * 0.5,
        radius: Math.random() * 2 + 1,
        alpha: Math.random() * 0.6 + 0.2,
        color: Math.random() > 0.85 ? '#f59e0b' : (Math.random() > 0.4 ? '#00f0ff' : '#089bd5')
      });
    }
  }

  function resize() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.parentElement ? canvas.parentElement.clientWidth : window.innerWidth;
    height = canvas.parentElement ? canvas.parentElement.clientHeight : window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    if (ctx) ctx.scale(dpr, dpr);
  }

  // 3D Projection Math
  function project(x, y, z, cx, cy) {
    // Apply Rotation
    const currentRotX = rotX + tiltX;
    const currentRotY = rotY + tiltY;

    // Y rotation
    const cosY = Math.cos(currentRotY);
    const sinY = Math.sin(currentRotY);
    const x1 = x * cosY - z * sinY;
    const z1 = z * cosY + x * sinY;

    // X rotation
    const cosX = Math.cos(currentRotX);
    const sinX = Math.sin(currentRotX);
    const y2 = y * cosX - z1 * sinX;
    const z2 = z1 * cosX + y * sinX;

    // Perspective Projection
    const fov = 750;
    const scale = fov / (fov + z2);
    return {
      x: cx + x1 * scale,
      y: cy + y2 * scale,
      scale: scale,
      z: z2
    };
  }

  function onMouseMove(e) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    targetTiltY = ((mx / width) - 0.5) * 0.8;
    targetTiltX = -((my / height) - 0.5) * 0.8;
  }

  function render() {
    if (!isRunning) return;

    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    // Position molecule slightly above center to balance the central hero title and buttons
    const cy = height * 0.38;

    // Smooth tilt lerp
    tiltX += (targetTiltX - tiltX) * 0.05;
    tiltY += (targetTiltY - tiltY) * 0.05;

    // Continuous ambient rotation
    rotY += 0.007;
    rotX = 0.28 + Math.sin(rotY * 0.5) * 0.08;
    electronPhase += 0.025;

    // -------------------------------------------------------------
    // 1. Ambient Background Particles & Floating Covalent Links
    // -------------------------------------------------------------
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.z += p.vz;

      if (p.x < -800) p.x = 800;
      if (p.x > 800) p.x = -800;
      if (p.y < -600) p.y = 600;
      if (p.y > 600) p.y = -600;
      if (p.z < -400) p.z = 400;
      if (p.z > 400) p.z = -400;

      const proj = project(p.x, p.y, p.z, cx, cy);
      if (proj.scale > 0) {
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, p.radius * proj.scale, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha * Math.min(Math.max(proj.scale * 0.8, 0.1), 0.9);
        ctx.fill();

        // Connect nearby particles
        for (let j = i + 1; j < Math.min(i + 4, particles.length); j++) {
          const p2 = particles[j];
          const dx = p.x - p2.x;
          const dy = p.y - p2.y;
          const dz = p.z - p2.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < 140) {
            const proj2 = project(p2.x, p2.y, p2.z, cx, cy);
            ctx.beginPath();
            ctx.moveTo(proj.x, proj.y);
            ctx.lineTo(proj2.x, proj2.y);
            ctx.strokeStyle = '#00f0ff';
            ctx.lineWidth = 0.6;
            ctx.globalAlpha = (1 - dist / 140) * 0.18;
            ctx.stroke();
          }
        }
      }
    }

    // -------------------------------------------------------------
    // 2. Central Atomic Nucleus Glowing Corona
    // -------------------------------------------------------------
    ctx.save();
    const coreGlow = ctx.createRadialGradient(cx, cy, 5, cx, cy, 180);
    coreGlow.addColorStop(0, 'rgba(0, 240, 255, 0.45)');
    coreGlow.addColorStop(0.35, 'rgba(8, 155, 213, 0.18)');
    coreGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = coreGlow;
    ctx.globalAlpha = 0.85 + Math.sin(rotY * 2) * 0.15;
    ctx.beginPath();
    ctx.arc(cx, cy, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // -------------------------------------------------------------
    // 3. 3D Benzene Ring (6 Carbon Atoms + Covalent Bonds)
    // -------------------------------------------------------------
    const ringNodes = [];
    const subNodes = [];

    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      const bx = Math.cos(angle) * BENZENE_RADIUS;
      const by = Math.sin(angle) * BENZENE_RADIUS;
      const bz = 0;
      ringNodes.push(project(bx, by, bz, cx, cy));

      const sx = Math.cos(angle) * RADIAL_SUBSTITUENTS;
      const sy = Math.sin(angle) * RADIAL_SUBSTITUENTS;
      subNodes.push(project(sx, sy, bz, cx, cy));
    }

    // Draw Benzene Outer Hexagon Bonds
    for (let i = 0; i < 6; i++) {
      const n1 = ringNodes[i];
      const n2 = ringNodes[(i + 1) % 6];

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(n1.x, n1.y);
      ctx.lineTo(n2.x, n2.y);
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 2.5 * ((n1.scale + n2.scale) / 2);
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 12;
      ctx.globalAlpha = 0.9;
      ctx.stroke();

      // Alternating Double Bond Resonance Lines
      if (i % 2 === 0) {
        const midX = (n1.x + n2.x) / 2;
        const midY = (n1.y + n2.y) / 2;
        const innerX1 = n1.x + (cx - n1.x) * 0.18;
        const innerY1 = n1.y + (cy - n1.y) * 0.18;
        const innerX2 = n2.x + (cx - n2.x) * 0.18;
        const innerY2 = n2.y + (cy - n2.y) * 0.18;

        ctx.beginPath();
        ctx.moveTo(innerX1, innerY1);
        ctx.lineTo(innerX2, innerY2);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.7)';
        ctx.lineWidth = 1.4 * n1.scale;
        ctx.stroke();
      }
      ctx.restore();

      // Radial Substituent Covalent Sticks
      const sn = subNodes[i];
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(n1.x, n1.y);
      ctx.lineTo(sn.x, sn.y);
      ctx.strokeStyle = 'rgba(8, 155, 213, 0.55)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2 * n1.scale;
      ctx.stroke();
      ctx.restore();
    }

    // Inner Delocalized Pi-Electron Resonance Ring
    ctx.save();
    ctx.beginPath();
    const resSegments = 40;
    const resRadius = BENZENE_RADIUS * 0.58;
    for (let j = 0; j <= resSegments; j++) {
      const a = (j / resSegments) * Math.PI * 2;
      const rx = Math.cos(a) * resRadius;
      const ry = Math.sin(a) * resRadius;
      const p = project(rx, ry, 0, cx, cy);
      if (j === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]);
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 10;
    ctx.globalAlpha = 0.75;
    ctx.stroke();
    ctx.restore();

    // -------------------------------------------------------------
    // 4. Draw Carbon Vertices and Substituent Labels
    // -------------------------------------------------------------
    for (let i = 0; i < 6; i++) {
      const rn = ringNodes[i];
      const sn = subNodes[i];

      // Carbon Atom Hexagonal Core
      ctx.save();
      ctx.beginPath();
      ctx.arc(rn.x, rn.y, 6.5 * rn.scale, 0, Math.PI * 2);
      ctx.fillStyle = '#051329';
      ctx.fill();
      ctx.lineWidth = 2 * rn.scale;
      ctx.strokeStyle = '#00f0ff';
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 12;
      ctx.stroke();

      // Small Center Node
      ctx.beginPath();
      ctx.arc(rn.x, rn.y, 2.5 * rn.scale, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      // Substituent Node & Text
      ctx.save();
      ctx.beginPath();
      ctx.arc(sn.x, sn.y, 4 * sn.scale, 0, Math.PI * 2);
      ctx.fillStyle = i === 2 ? '#f59e0b' : '#089bd5';
      ctx.shadowColor = i === 2 ? '#f59e0b' : '#089bd5';
      ctx.shadowBlur = 8;
      ctx.fill();

      // Typography Formula
      ctx.font = `${Math.round(10 * sn.scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = i === 2 ? '#fcd34d' : '#a5f3fc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ATOM_LABELS[i], sn.x + (sn.x - rn.x) * 0.22, sn.y + (sn.y - rn.y) * 0.22);
      ctx.restore();
    }

    // -------------------------------------------------------------
    // 5. 3D Quantum Electron Orbital Shells & Travelling Electrons
    // -------------------------------------------------------------
    for (let o = 0; o < ORBIT_COUNT; o++) {
      const orbitTilt = (o * Math.PI) / 3;
      const orbitRadius = BENZENE_RADIUS * (1.65 + o * 0.35);
      const segments = 60;

      ctx.save();
      ctx.beginPath();
      for (let s = 0; s <= segments; s++) {
        const u = (s / segments) * Math.PI * 2;
        // Orbit in tilted 3D plane
        const ox = Math.cos(u) * orbitRadius;
        const oy = Math.sin(u) * orbitRadius * Math.cos(orbitTilt);
        const oz = Math.sin(u) * orbitRadius * Math.sin(orbitTilt);
        const pt = project(ox, oy, oz, cx, cy);
        if (s === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = o === 1 ? 'rgba(245, 158, 11, 0.35)' : 'rgba(0, 240, 255, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();

      // Orbiting Quantum Electrons
      for (let e = 0; e < ELECTRONS_PER_ORBIT; e++) {
        const u = electronPhase * (o % 2 === 0 ? 1 : -1.2) + (e * Math.PI);
        const ox = Math.cos(u) * orbitRadius;
        const oy = Math.sin(u) * orbitRadius * Math.cos(orbitTilt);
        const oz = Math.sin(u) * orbitRadius * Math.sin(orbitTilt);
        const pt = project(ox, oy, oz, cx, cy);

        if (pt.scale > 0) {
          ctx.save();
          // Electron Flare
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4.5 * pt.scale, 0, Math.PI * 2);
          ctx.fillStyle = o === 1 ? '#fcd34d' : '#ffffff';
          ctx.shadowColor = o === 1 ? '#f59e0b' : '#00f0ff';
          ctx.shadowBlur = 15;
          ctx.fill();

          // Tracer Tail
          const trailU = u - 0.15 * (o % 2 === 0 ? 1 : -1.2);
          const tox = Math.cos(trailU) * orbitRadius;
          const toy = Math.sin(trailU) * orbitRadius * Math.cos(orbitTilt);
          const toz = Math.sin(trailU) * orbitRadius * Math.sin(orbitTilt);
          const tpt = project(tox, toy, toz, cx, cy);

          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(tpt.x, tpt.y);
          ctx.strokeStyle = o === 1 ? 'rgba(245, 158, 11, 0.6)' : 'rgba(0, 240, 255, 0.7)';
          ctx.lineWidth = 2.5 * pt.scale;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    animId = requestAnimationFrame(render);
  }

  // Public Interface
  window.TronSplashCanvas = {
    start: function() {
      canvas = document.getElementById('tron-splash-canvas');
      if (!canvas) return;
      ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (isRunning) return;
      isRunning = true;

      initParticles();
      resize();

      window.addEventListener('resize', resize, { passive: true });
      window.addEventListener('mousemove', onMouseMove, { passive: true });

      animId = requestAnimationFrame(render);
    },

    stop: function() {
      isRunning = false;
      if (animId) {
        cancelAnimationFrame(animId);
        animId = null;
      }
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
    }
  };

  // Auto-ignite 3D canvas if splash screen is visible on load
  function autoStartIfPresent() {
    const splash = document.getElementById('tron-splash-screen');
    if (splash && splash.style.display !== 'none' && !splash.classList.contains('splash-exit')) {
      window.TronSplashCanvas.start();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoStartIfPresent);
  } else {
    autoStartIfPresent();
  }
})();
