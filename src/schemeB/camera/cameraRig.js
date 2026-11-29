import * as THREE from 'three';

export function createCameraRig({ camera, terrainSystem, collisionSystem }) {
  let camYaw = 0;
  let camPitch = 0.24;
  let outdoorDist = 5.6;
  let currentDist = 5.6;
  let indoorBlend = 0; // 0 = outdoor, 1 = compact indoor over-shoulder
  let viewMode = 'third'; // 'third' | 'first'

  const smoothedTarget = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();
  let initialized = false;

  function setViewMode(nextMode) {
    viewMode = nextMode === 'first' ? 'first' : 'third';
    return viewMode;
  }

  function toggleViewMode() {
    viewMode = viewMode === 'third' ? 'first' : 'third';
    return viewMode;
  }

  function rotateByDelta(dx, dy) {
    camYaw -= dx;
    const minPitch = viewMode === 'first' ? -0.88 : -0.42;
    const maxPitch = viewMode === 'first' ? 0.92 : 1.12;
    camPitch = THREE.MathUtils.clamp(camPitch + dy, minPitch, maxPitch);
  }

  function zoomByWheel(deltaY) {
    if (viewMode === 'first') return;
    outdoorDist = THREE.MathUtils.clamp(outdoorDist + deltaY * 0.006, 2.2, 22);
  }

  function setPose({ yaw, pitch, dist }) {
    if (typeof yaw === 'number') camYaw = yaw;
    if (typeof pitch === 'number') camPitch = pitch;
    if (typeof dist === 'number') {
      outdoorDist = dist;
      currentDist = dist;
    }
  }

  function snapImmediate(player, indoorZone = null) {
    indoorBlend = indoorZone ? 1 : 0;
    const targetDist = indoorZone ? 1.38 : outdoorDist;
    currentDist = targetDist;
    smoothedTarget.set(player.x, player.y + (indoorZone ? 1.56 : 1.78), player.z);
    initialized = true;
    update(player, 1.0, indoorZone, true);
  }

  function update(player, dt, indoorZone = null, immediate = false) {
    if (!initialized) {
      smoothedTarget.set(player.x, player.y + 1.75, player.z);
      initialized = true;
    }

    // Drone aerial mode always uses free aerial look
    if (player.mode === 'drone') {
      camera.position.set(player.x, player.y, player.z);
      const lookX = player.x - Math.sin(camYaw) * Math.cos(camPitch) * 20;
      const lookY = player.y - Math.sin(camPitch) * 20;
      const lookZ = player.z - Math.cos(camYaw) * Math.cos(camPitch) * 20;
      camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    const targetIndoor = indoorZone ? 1 : 0;
    indoorBlend = immediate
      ? targetIndoor
      : THREE.MathUtils.lerp(indoorBlend, targetIndoor, Math.min(1, dt * 7.5));

    // First-person close inspection view (V key)
    if (viewMode === 'first') {
      const eyeH = player.mode === 'scooter' ? 1.76 : 1.62;
      const eyeX = player.x;
      const eyeY = player.y + eyeH;
      const eyeZ = player.z;
      if (immediate) {
        camera.position.set(eyeX, eyeY, eyeZ);
      } else {
        camera.position.lerp(desiredCamPos.set(eyeX, eyeY, eyeZ), Math.min(1, dt * 22));
      }
      const lookX = camera.position.x - Math.sin(camYaw) * Math.cos(camPitch) * 8;
      const lookY = camera.position.y - Math.sin(camPitch) * 8;
      const lookZ = camera.position.z - Math.cos(camYaw) * Math.cos(camPitch) * 8;
      camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    // Third-person dual-state camera: outdoor GTA chase <-> compact indoor over-shoulder
    const compactIndoorDist = 1.38;
    const modeOutdoorDist = player.mode === 'scooter' ? Math.max(outdoorDist, 7.2) : outdoorDist;
    const goalDist = THREE.MathUtils.lerp(modeOutdoorDist, compactIndoorDist, indoorBlend);
    currentDist = immediate
      ? goalDist
      : THREE.MathUtils.lerp(currentDist, goalDist, Math.min(1, dt * 8.5));

    const shoulderOffset = 0.24 * indoorBlend;
    const rightX = Math.cos(camYaw) * shoulderOffset;
    const rightZ = -Math.sin(camYaw) * shoulderOffset;

    const headHeight = THREE.MathUtils.lerp(1.82, 1.56, indoorBlend);
    const rawTarget = new THREE.Vector3(player.x + rightX, player.y + headHeight, player.z + rightZ);
    if (immediate) {
      smoothedTarget.copy(rawTarget);
    } else {
      smoothedTarget.lerp(rawTarget, Math.min(1, dt * 16));
    }

    const effectivePitch = indoorZone
      ? THREE.MathUtils.clamp(camPitch, -0.28, 0.52)
      : camPitch;

    const cx = smoothedTarget.x + Math.sin(camYaw) * Math.cos(effectivePitch) * currentDist;
    const cz = smoothedTarget.z + Math.cos(camYaw) * Math.cos(effectivePitch) * currentDist;
    let cy = smoothedTarget.y + Math.sin(effectivePitch) * currentDist;

    if (!indoorZone) {
      const groundAtCam = terrainSystem.getTerrainHeight(cx, cz);
      cy = Math.max(groundAtCam + 1.15, cy);
    }

    desiredCamPos.set(cx, cy, cz);
    const safeCamPos = collisionSystem.clampCameraAgainstWalls(
      smoothedTarget,
      desiredCamPos,
      indoorZone,
    );

    if (immediate) {
      camera.position.copy(safeCamPos);
    } else {
      camera.position.lerp(safeCamPos, Math.min(1, dt * 14));
    }

    camera.lookAt(smoothedTarget.x, smoothedTarget.y - 0.08 * indoorBlend, smoothedTarget.z);
  }

  return {
    getYaw: () => camYaw,
    getPitch: () => camPitch,
    getViewMode: () => viewMode,
    getIndoorBlend: () => indoorBlend,
    setViewMode,
    toggleViewMode,
    rotateByDelta,
    zoomByWheel,
    setPose,
    snapImmediate,
    update,
  };
}
