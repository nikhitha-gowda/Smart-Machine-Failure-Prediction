import * as THREE from "three";

export function initMachineScene() {
  const host = document.querySelector("#machine-canvas");
  const stage = document.querySelector("#machine-stage");
  const loading = document.querySelector("#scene-loading");
  if (!host || !stage) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  } catch {
    loading.textContent = "3D UNAVAILABLE — DASHBOARD REMAINS READY";
    loading.classList.add("scene-fallback");
    return;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  camera.position.set(6.6, 4.1, 8.7);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.matchMedia("(max-width: 700px)").matches ? 1.25 : 1.7));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0x9bd6dc, 0x18202a, 2.0));
  const keyLight = new THREE.DirectionalLight(0xc8f8ff, 4.2);
  keyLight.position.set(-4, 8, 6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0x00d9d4, 30, 12);
  rimLight.position.set(4, 3, -3);
  scene.add(rimLight);
  const warmLight = new THREE.PointLight(0xf19b45, 12, 8);
  warmLight.position.set(-3, 0.5, 3);
  scene.add(warmLight);

  const machine = new THREE.Group();
  scene.add(machine);
  const metal = new THREE.MeshStandardMaterial({ color: 0x596a70, metalness: 0.88, roughness: 0.3 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1d2b31, metalness: 0.82, roughness: 0.37 });
  const casingMat = new THREE.MeshStandardMaterial({ color: 0x273b42, metalness: 0.73, roughness: 0.3 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x9eafb1, metalness: 0.95, roughness: 0.22 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x05dfd2, emissive: 0x00bdb4, emissiveIntensity: 2.3, metalness: 0.25, roughness: 0.2 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x101619, metalness: 0.08, roughness: 0.85 });
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 256;
  textureCanvas.height = 256;
  const textureContext = textureCanvas.getContext("2d");
  textureContext.fillStyle = "#808080";
  textureContext.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i += 1) {
    const tone = 80 + Math.floor(Math.random() * 96);
    textureContext.fillStyle = `rgba(${tone},${tone},${tone},${Math.random() * 0.16})`;
    textureContext.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 11, 1);
  }
  const brushedTexture = new THREE.CanvasTexture(textureCanvas);
  brushedTexture.wrapS = THREE.RepeatWrapping;
  brushedTexture.wrapT = THREE.RepeatWrapping;
  brushedTexture.repeat.set(3, 2);
  casingMat.bumpMap = brushedTexture;
  casingMat.bumpScale = 0.018;

  function box(parent, dims, mat, pos, bevel = 0) {
    const geometry = bevel
      ? new THREE.BoxGeometry(...dims, 3, 3, 3)
      : new THREE.BoxGeometry(...dims);
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(...pos);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function cylinder(parent, radiusTop, radiusBottom, height, mat, pos, segments = 48) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), mat);
    mesh.position.set(...pos);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  box(machine, [5.2, 0.38, 2.9], darkMetal, [0, -1.08, 0]);
  box(machine, [4.5, 0.12, 2.35], metal, [0, -0.83, 0]);
  for (const x of [-1.7, 1.7]) {
    box(machine, [0.42, 0.35, 2.15], rubber, [x, -0.57, 0]);
    box(machine, [0.48, 0.1, 2.2], edgeMat, [x, -0.36, 0]);
  }

  const motor = new THREE.Group();
  machine.add(motor);
  cylinder(motor, 1.03, 1.03, 2.65, casingMat, [0, 0, 0], 64).rotation.z = Math.PI / 2;
  cylinder(motor, 1.08, 1.08, 0.2, edgeMat, [-1.35, 0, 0], 64).rotation.z = Math.PI / 2;
  cylinder(motor, 1.08, 1.08, 0.2, darkMetal, [1.35, 0, 0], 64).rotation.z = Math.PI / 2;
  cylinder(motor, 0.84, 0.84, 0.16, metal, [-1.48, 0, 0], 64).rotation.z = Math.PI / 2;
  cylinder(motor, 0.25, 0.25, 0.3, edgeMat, [-1.62, 0, 0], 32).rotation.z = Math.PI / 2;
  box(motor, [2.6, 0.3, 0.35], darkMetal, [0, 1.13, 0]);
  box(motor, [1.3, 0.14, 0.52], edgeMat, [0.15, 1.34, 0]);
  box(motor, [0.52, 0.18, 0.62], darkMetal, [1.55, 1.05, 0]);
  box(motor, [0.44, 0.13, 0.54], edgeMat, [1.55, 1.19, 0]);

  const finGeometry = new THREE.BoxGeometry(2.42, 0.095, 0.09);
  const fins = new THREE.InstancedMesh(finGeometry, darkMetal, 19);
  const finDummy = new THREE.Object3D();
  for (let i = 0; i < 19; i += 1) {
    finDummy.position.set(0, -0.72 + i * 0.08, 0);
    finDummy.rotation.z = (i % 2 ? 0.012 : -0.012);
    finDummy.updateMatrix();
    fins.setMatrixAt(i, finDummy.matrix);
  }
  fins.castShadow = true;
  motor.add(fins);

  const rotor = new THREE.Group();
  rotor.position.set(-1.77, 0, 0);
  motor.add(rotor);
  const rotorCore = cylinder(rotor, 0.56, 0.56, 0.15, darkMetal, [0, 0, 0], 40);
  rotorCore.rotation.z = Math.PI / 2;
  const toothGeometry = new THREE.BoxGeometry(0.23, 0.16, 0.12);
  const gearTeeth = new THREE.InstancedMesh(toothGeometry, edgeMat, 12);
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    finDummy.position.set(-0.02, Math.cos(angle) * 0.57, Math.sin(angle) * 0.57);
    finDummy.rotation.set(angle, 0, 0);
    finDummy.updateMatrix();
    gearTeeth.setMatrixAt(i, finDummy.matrix);
  }
  gearTeeth.castShadow = true;
  rotor.add(gearTeeth);
  const hub = cylinder(rotor, 0.21, 0.21, 0.22, glowMat, [-0.08, 0, 0], 32);
  hub.rotation.z = Math.PI / 2;

  const boltMat = new THREE.MeshStandardMaterial({ color: 0xb6c1bd, metalness: 0.96, roughness: 0.24 });
  const boltGeometry = new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12);
  const bolts = new THREE.InstancedMesh(boltGeometry, boltMat, 16);
  for (let i = 0; i < 16; i += 1) {
    const ring = i < 8 ? 0 : 1;
    const angle = ((i % 8) / 8) * Math.PI * 2;
    finDummy.position.set(ring ? 1.48 : -1.48, Math.cos(angle) * 0.84, Math.sin(angle) * 0.84);
    finDummy.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    finDummy.updateMatrix();
    bolts.setMatrixAt(i, finDummy.matrix);
  }
  bolts.castShadow = true;
  machine.add(bolts);

  const sensor = new THREE.Group();
  sensor.position.set(1.42, 1.45, 0);
  machine.add(sensor);
  cylinder(sensor, 0.13, 0.13, 0.19, darkMetal, [0, 0, 0], 20);
  const sensorLens = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 18), glowMat);
  sensorLens.position.y = 0.12;
  sensor.add(sensorLens);
  const lensLight = new THREE.PointLight(0x00e3d7, 1.7, 2.5);
  lensLight.position.y = 0.3;
  sensor.add(lensLight);
  box(machine, [0.95, 0.13, 0.72], darkMetal, [0.95, -0.25, 1.35]);
  box(machine, [0.85, 0.065, 0.62], glowMat, [0.95, -0.14, 1.35]);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x091116, roughness: 0.82, metalness: 0.12 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.32;
  floor.receiveShadow = true;
  scene.add(floor);
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(3.2, 64), new THREE.MeshBasicMaterial({ color: 0x071115, transparent: true, opacity: 0.65 }));
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.set(0, -1.3, 0);
  scene.add(shadowDisc);

  let targetX = 0;
  let targetY = 0;
  let zoom = 1;
  let dragging = false;
  let prevX = 0;
  let prevY = 0;
  let visible = true;
  let running = false;
  let frame = 0;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !running) {
      running = true;
      frame = requestAnimationFrame(animate);
    } else if (!visible && running) {
      cancelAnimationFrame(frame);
      running = false;
    }
  }, { threshold: 0.05 });
  observer.observe(stage);
  const resizeObserver = new ResizeObserver(() => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  });
  resizeObserver.observe(host);

  function pointerDown(event) {
    dragging = true;
    prevX = event.clientX;
    prevY = event.clientY;
    host.setPointerCapture(event.pointerId);
  }
  function pointerMove(event) {
    if (!dragging) return;
    targetY += (event.clientX - prevX) * 0.008;
    targetX += (event.clientY - prevY) * 0.006;
    targetX = THREE.MathUtils.clamp(targetX, -0.45, 0.55);
    prevX = event.clientX;
    prevY = event.clientY;
    document.querySelector("#coord-x").textContent = `${targetX >= 0 ? "+" : ""}${Math.round(targetX * 100)}`;
    document.querySelector("#coord-y").textContent = `${targetY >= 0 ? "+" : ""}${Math.round(targetY * 100)}`;
  }
  function pointerUp() { dragging = false; }
  function wheel(event) { event.preventDefault(); zoom = THREE.MathUtils.clamp(zoom + event.deltaY * 0.001, 0.75, 1.35); }
  host.addEventListener("pointerdown", pointerDown);
  host.addEventListener("pointermove", pointerMove);
  host.addEventListener("pointerup", pointerUp);
  host.addEventListener("pointercancel", pointerUp);
  host.addEventListener("wheel", wheel, { passive: false });

  let flagged = false;
  let scrollProgress = 0;
  function updateScrollCamera() {
    if (reducedMotion) return;
    const bounds = stage.getBoundingClientRect();
    scrollProgress = THREE.MathUtils.clamp(-bounds.top / (window.innerHeight + bounds.height), 0, 1);
  }
  window.addEventListener("scroll", updateScrollCamera, { passive: true });
  updateScrollCamera();
  window.addEventListener("prediction:received", (event) => {
    flagged = Boolean(event.detail.flagged);
    const color = flagged ? 0xff4c45 : 0x00e1d3;
    glowMat.color.setHex(color);
    glowMat.emissive.setHex(flagged ? 0xc81c18 : 0x00bdb4);
    lensLight.color.setHex(color);
    lensLight.intensity = flagged ? 3.2 : 1.7;
  });

  function animate() {
    if (!visible) { running = false; return; }
    frame = requestAnimationFrame(animate);
    const time = performance.now() * 0.001;
    if (!reducedMotion) rotor.rotation.x += flagged ? 0.034 : 0.018;
    machine.rotation.y += (targetY + (reducedMotion ? 0 : Math.sin(time * 0.18) * 0.035) - machine.rotation.y) * 0.035;
    machine.rotation.x += (targetX - machine.rotation.x) * 0.04;
    const baseDistance = 11.1 / zoom;
    camera.position.set(baseDistance * 0.61, 4.1 / zoom - scrollProgress * 0.28, baseDistance * 0.8);
    camera.lookAt(0, scrollProgress * 0.16, 0);
    renderer.render(scene, camera);
  }
  running = true;
  animate();
  loading.classList.add("is-loaded");
  window.setTimeout(() => loading.remove(), 600);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    resizeObserver.disconnect();
    window.removeEventListener("scroll", updateScrollCamera);
    renderer.dispose();
    host.replaceChildren();
  };
}
