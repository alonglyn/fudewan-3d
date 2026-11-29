import * as THREE from 'three';

const STEP_OVER_MAX_H = 0.105; // 10.5cm: steps smoothly over 7.5cm bluestone_threshold while colliding with furniture/basins
const PLAYER_HEIGHT = 1.72;

export function createCollisionSystem({ worldBuilder, assetManager }) {
  let staticShellBoxes = [];
  let dynamicBoxes = [];
  let indoorZones = [];

  function localBoxToWorld(rootGroup, minX, minY, minZ, maxX, maxY, maxZ, meta = {}) {
    const pos = rootGroup.position;
    const yaw = rootGroup.rotation.y || 0;
    if (Math.abs(yaw) < 1e-5) {
      return {
        minX: pos.x + minX,
        maxX: pos.x + maxX,
        minY: pos.y + minY,
        maxY: pos.y + maxY,
        minZ: pos.z + minZ,
        maxZ: pos.z + maxZ,
        ...meta,
      };
    }
    const corners = [
      [minX, minZ],
      [maxX, minZ],
      [minX, maxZ],
      [maxX, maxZ],
    ];
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let wMinX = Infinity;
    let wMaxX = -Infinity;
    let wMinZ = Infinity;
    let wMaxZ = -Infinity;
    for (const [ lx, lz ] of corners) {
      const wx = pos.x + lx * c + lz * s;
      const wz = pos.z - lx * s + lz * c;
      wMinX = Math.min(wMinX, wx);
      wMaxX = Math.max(wMaxX, wx);
      wMinZ = Math.min(wMinZ, wz);
      wMaxZ = Math.max(wMaxZ, wz);
    }
    return {
      minX: wMinX,
      maxX: wMaxX,
      minY: pos.y + minY,
      maxY: pos.y + maxY,
      minZ: wMinZ,
      maxZ: wMaxZ,
      ...meta,
    };
  }

  function rebuildColliders() {
    staticShellBoxes = [];
    dynamicBoxes = [];
    indoorZones = [];

    for (const [, entry] of worldBuilder.getLoadedPrefabs()) {
      const { prefabData, rootGroup, instanceMap } = entry;
      const door = prefabData.shell?.doorway || { position: [0, 0, 0], size: [1.5, 2.25] };
      const doorMinX = door.position[0] - door.size[0] / 2;
      const doorMaxX = door.position[0] + door.size[0] / 2;
      const doorTopY = door.position[1] + door.size[1];

      // Room perimeter walls leaving crisp 1.5m open doorway channel [doorMinX, doorMaxX]
      staticShellBoxes.push(
        localBoxToWorld(rootGroup, -3.02, -0.3, -5.24, 3.02, 3.15, -4.98, { kind: 'wall', tag: 'back_wall' }),
        localBoxToWorld(rootGroup, -3.02, -0.3, -5.15, -2.78, 3.15, 0.08, { kind: 'wall', tag: 'left_wall' }),
        localBoxToWorld(rootGroup, 2.78, -0.3, -5.15, 3.02, 3.15, 0.08, { kind: 'wall', tag: 'right_wall' }),
        localBoxToWorld(rootGroup, -3.02, -0.3, -0.18, doorMinX, 3.15, 0.04, { kind: 'wall', tag: 'facade_left' }),
        localBoxToWorld(rootGroup, doorMaxX, -0.3, -0.18, 3.02, 3.15, 0.04, { kind: 'wall', tag: 'facade_right' }),
        localBoxToWorld(rootGroup, doorMinX, doorTopY, -0.18, doorMaxX, 3.15, 0.04, { kind: 'wall', tag: 'facade_header' }),
      );

      // Low side curbs along the 15m stone street so player stays nicely guided on narrow alley steps if brushing edges
      const street = prefabData.shell?.street;
      if (street) {
        const sEndZ = street.startZ + street.length;
        staticShellBoxes.push(
          localBoxToWorld(rootGroup, street.x[0] - 0.3, -3.2, street.startZ, street.x[0] - 0.04, 0.35, sEndZ, { kind: 'curb' }),
          localBoxToWorld(rootGroup, street.x[1] + 0.04, -3.2, street.startZ, street.x[1] + 0.3, 0.35, sEndZ, { kind: 'curb' }),
        );
      }

      // Indoor trigger volume + slight doorway vestibule padding for smooth camera transition
      if (prefabData.indoorTrigger) {
        const [cx, cy, cz] = prefabData.indoorTrigger.center;
        const [sx, sy, sz] = prefabData.indoorTrigger.size;
        const trigBox = localBoxToWorld(
          rootGroup,
          cx - sx / 2,
          cy - sy / 2 - 0.25,
          cz - sz / 2,
          cx + sx / 2,
          cy + sy / 2 + 0.35,
          Math.max(cz + sz / 2, 0.22),
          { prefabId: prefabData.id },
        );
        const roomBounds = localBoxToWorld(rootGroup, -2.76, 0, -4.96, 2.76, 3.02, -0.06);
        indoorZones.push({
          prefabId: prefabData.id,
          name: prefabData.name,
          trigger: trigBox,
          roomBounds,
          doorMinX: rootGroup.position.x + doorMinX,
          doorMaxX: rootGroup.position.x + doorMaxX,
          doorZ: rootGroup.position.z,
          ceilingY: rootGroup.position.y + 3.02,
        });
      }

      // Furniture & prop box colliders
      for (const [, item] of instanceMap) {
        const asset = item.asset || assetManager.getAsset(item.data.assetId);
        if (!asset || asset.collider?.type !== 'box') continue;

        const sc = typeof item.data.scale === 'number' ? item.data.scale : 1;
        const [cw, ch, cd] = asset.collider.size.map((v) => v * sc);
        const [ix, iy, iz] = item.data.position;
        const iyaw = item.data.rotation?.[1] || 0;
        const c = Math.cos(iyaw);
        const s = Math.sin(iyaw);
        const halfX = (Math.abs(c) * cw + Math.abs(s) * cd) / 2;
        const halfZ = (Math.abs(s) * cw + Math.abs(c) * cd) / 2;
        const centerX = ix + (asset.pivot === 'back-center' ? s * (cd / 2) : 0);
        const centerZ = iz + (asset.pivot === 'back-center' ? c * (cd / 2) : 0);
        const bottomY =
          iy - (asset.pivot === 'top-center' ? ch : asset.pivot === 'back-center' ? ch / 2 : 0);

        dynamicBoxes.push(
          localBoxToWorld(
            rootGroup,
            centerX - halfX,
            bottomY,
            centerZ - halfZ,
            centerX + halfX,
            bottomY + ch,
            centerZ + halfZ,
            {
              kind: 'prop',
              instanceId: item.data.id,
              localHeight: ch,
            },
          ),
        );
      }
    }
  }

  function resolveHorizontalMove(prevX, prevZ, nextX, nextZ, feetY, radius = 0.27) {
    let x = nextX;
    let z = nextZ;
    const headY = feetY + PLAYER_HEIGHT;
    const allBoxes = [...staticShellBoxes, ...dynamicBoxes];

    // 3 iterative passes provide silky wall/corner sliding without snagging
    for (let pass = 0; pass < 3; pass++) {
      for (const box of allBoxes) {
        // Skip low thresholds (<= 10.5cm) so player walks seamlessly through doorway over bluestone_threshold
        const boxHeightAboveFeet = box.maxY - feetY;
        if (box.kind === 'prop' && (box.localHeight <= STEP_OVER_MAX_H || boxHeightAboveFeet <= STEP_OVER_MAX_H)) {
          continue;
        }
        if (box.maxY <= feetY + STEP_OVER_MAX_H || box.minY >= headY) {
          continue;
        }

        const closestX = THREE.MathUtils.clamp(x, box.minX, box.maxX);
        const closestZ = THREE.MathUtils.clamp(z, box.minZ, box.maxZ);
        const dx = x - closestX;
        const dz = z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radius * radius) {
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            x += (dx / dist) * push;
            z += (dz / dist) * push;
          } else {
            // Center inside AABB: push out along shallowest axis
            const penLeft = Math.abs(x - box.minX);
            const penRight = Math.abs(box.maxX - x);
            const penBack = Math.abs(z - box.minZ);
            const penFront = Math.abs(box.maxZ - z);
            const minPen = Math.min(penLeft, penRight, penBack, penFront);
            if (minPen === penLeft) x = box.minX - radius;
            else if (minPen === penRight) x = box.maxX + radius;
            else if (minPen === penBack) z = box.minZ - radius;
            else z = box.maxZ + radius;
          }
        }
      }
    }

    return { x, z };
  }

  function getSupportSurfaceY(x, z, terrainY, radius = 0.24) {
    let supportY = terrainY;
    for (const box of dynamicBoxes) {
      if (box.localHeight <= STEP_OVER_MAX_H && box.maxY <= terrainY + STEP_OVER_MAX_H + 0.04) {
        if (
          x + radius > box.minX &&
          x - radius < box.maxX &&
          z + radius > box.minZ &&
          z - radius < box.maxZ
        ) {
          supportY = Math.max(supportY, box.maxY);
        }
      }
    }
    return supportY;
  }

  function queryIndoorZone(x, y, z) {
    const probeY = y + 1.0;
    for (const zone of indoorZones) {
      const t = zone.trigger;
      if (
        x >= t.minX &&
        x <= t.maxX &&
        probeY >= t.minY &&
        probeY <= t.maxY &&
        z >= t.minZ &&
        z <= t.maxZ
      ) {
        return zone;
      }
    }
    return null;
  }

  function clampCameraAgainstWalls(targetPos, desiredPos, activeIndoorZone) {
    const out = desiredPos.clone();

    if (activeIndoorZone) {
      const rb = activeIndoorZone.roomBounds;
      const inDoorwayCorridor =
        out.x > activeIndoorZone.doorMinX + 0.14 &&
        out.x < activeIndoorZone.doorMaxX - 0.14 &&
        targetPos.x > activeIndoorZone.doorMinX - 0.25 &&
        targetPos.x < activeIndoorZone.doorMaxX + 0.25;

      out.x = THREE.MathUtils.clamp(out.x, rb.minX + 0.18, rb.maxX - 0.18);
      out.y = THREE.MathUtils.clamp(out.y, rb.minY + 0.45, activeIndoorZone.ceilingY - 0.18);
      const maxAllowedZ = inDoorwayCorridor ? activeIndoorZone.doorZ + 1.35 : rb.maxZ - 0.12;
      out.z = THREE.MathUtils.clamp(out.z, rb.minZ + 0.18, maxAllowedZ);
      return out;
    }

    // Outdoor segment check against shop exterior walls so camera doesn't clip into shop wall from outside
    const dir = out.clone().sub(targetPos);
    const totalLen = dir.length();
    if (totalLen < 1e-4) return out;
    dir.divideScalar(totalLen);

    let minHit = totalLen;
    const ray = new THREE.Ray(targetPos, dir);
    const tmpBox = new THREE.Box3();
    const hitPt = new THREE.Vector3();

    for (const b of staticShellBoxes) {
      if (b.kind !== 'wall') continue;
      tmpBox.min.set(b.minX - 0.12, b.minY, b.minZ - 0.12);
      tmpBox.max.set(b.maxX + 0.12, b.maxY, b.maxZ + 0.12);
      if (tmpBox.containsPoint(targetPos)) continue;
      if (ray.intersectBox(tmpBox, hitPt)) {
        const d = targetPos.distanceTo(hitPt);
        if (d < minHit) {
          minHit = Math.max(0.45, d - 0.16);
        }
      }
    }

    if (minHit < totalLen) {
      out.copy(targetPos).addScaledVector(dir, minHit);
    }
    return out;
  }

  return {
    rebuildColliders,
    resolveHorizontalMove,
    getSupportSurfaceY,
    queryIndoorZone,
    clampCameraAgainstWalls,
  };
}
