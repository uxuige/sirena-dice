import './style.css'
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
// Импортируем окружение для красивых отражений
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as CANNON from 'cannon-es';

// --- НАСТРОЙКИ ---
const DICE_SIZE = 3.2; 
const THROW_FORCE = 1.5; 
const SHAKE_MULTIPLIER = 5.0;
const MAX_VELOCITY = 50; 
const CEILING_HEIGHT = 20;

const container = document.getElementById('app-container');

// --- 1. VISUALS (THREE.JS) ---
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.1, 100);
camera.position.set(0, 0, 40); 

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setClearColor(0x000000, 0);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Включаем правильную цветопередачу для реализма
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.getElementById('canvas-container').appendChild(renderer.domElement);

// --- ОКРУЖЕНИЕ (ВАЖНО ДЛЯ СТЕКЛА/ПЛАСТИКА) ---
// Создаем виртуальную комнату, чтобы кубику было что отражать
const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

// Свет
const ambient = new THREE.AmbientLight(0xffffff, 0.5);
scene.add(ambient);
const spot = new THREE.SpotLight(0xffffff, 2.0); // Свет поярче
spot.position.set(10, 20, 40);
spot.angle = Math.PI / 6;
spot.penumbra = 1;
spot.castShadow = true;
spot.shadow.mapSize.width = 2048;
spot.shadow.mapSize.height = 2048;
spot.shadow.bias = -0.0001;
scene.add(spot);

// Дополнительный контровой свет для красоты граней
const rimLight = new THREE.PointLight(0xffffff, 2.0);
rimLight.position.set(-10, -10, -10);
scene.add(rimLight);

// Тень
const shadowGeo = new THREE.PlaneGeometry(500, 500);
const shadowMat = new THREE.ShadowMaterial({ opacity: 0.4 });
const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
shadowPlane.position.z = -DICE_SIZE / 2 - 0.1; 
shadowPlane.receiveShadow = true;
scene.add(shadowPlane);

// --- ТЕКСТУРЫ ---
function createFaceTexture(num) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext('2d');
    
    // Фон делаем полностью прозрачным или чуть тонированным,
    // чтобы работал эффект стекла (Transmission) самого материала
    ctx.fillStyle = '#58398d'; 
    ctx.fillRect(0, 0, 512, 512);
    
    // Белые точки
    ctx.fillStyle = '#ffffff';
    const r = 50; 
    const c = 256; const l = 116; const h = 396;
    
    function dot(x, y) { 
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.fill(); 
        // Тень внутри точки для объема
        ctx.shadowColor = 'rgba(0,0,0,0.2)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 5;
    }

    if (num===1) dot(c,c);
    if (num===2) { dot(l,l); dot(h,h); }
    if (num===3) { dot(l,l); dot(c,c); dot(h,h); }
    if (num===4) { dot(l,l); dot(h,l); dot(l,h); dot(h,h); }
    if (num===5) { dot(l,l); dot(h,l); dot(c,c); dot(l,h); dot(h,h); }
    if (num===6) { dot(l,l); dot(h,l); dot(l,c); dot(h,c); dot(l,h); dot(h,h); }
    
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

// --- МАТЕРИАЛ "ЖЕЛЕЙНЫЙ ПЛАСТИК" ---
const geometry = new RoundedBoxGeometry(DICE_SIZE, DICE_SIZE, DICE_SIZE, 6, 0.6);

const materialBase = {
    color: 0xffffff,       // Базовый цвет (тонируется картой)
    roughness: 0.1,        // Гладкий как стекло
    metalness: 0.0,        // Не металл
    transmission: 0.2,     // Полупрозрачность (свет проходит сквозь)
    thickness: 3.5,        // Толщина объема (для преломления)
    ior: 1.5,              // Индекс преломления (как у пластика)
    
    // ГЛУБОКИЙ ФИОЛЕТОВЫЙ ВНУТРИ
    attenuationColor: new THREE.Color('#4a0e6e'), 
    attenuationDistance: 5.0, // Насколько быстро свет темнеет внутри
    
    clearcoat: 1.0,        // Лак сверху
    clearcoatRoughness: 0.05
};

const materials = [
    new THREE.MeshPhysicalMaterial({ map: createFaceTexture(1), ...materialBase }),
    new THREE.MeshPhysicalMaterial({ map: createFaceTexture(6), ...materialBase }),
    new THREE.MeshPhysicalMaterial({ map: createFaceTexture(2), ...materialBase }),
    new THREE.MeshPhysicalMaterial({ map: createFaceTexture(5), ...materialBase }),
    new THREE.MeshPhysicalMaterial({ map: createFaceTexture(3), ...materialBase }),
    new THREE.MeshPhysicalMaterial({ map: createFaceTexture(4), ...materialBase }),
];

const diceMesh = new THREE.Mesh(geometry, materials);
diceMesh.castShadow = true; diceMesh.receiveShadow = true;
scene.add(diceMesh);

// --- 2. PHYSICS (CANNON.JS) ---
// ФИЗИКА ОСТАЕТСЯ БЕЗ ИЗМЕНЕНИЙ
const world = new CANNON.World();
world.gravity.set(0, 0, -50); 
world.allowSleep = true;
world.solver.iterations = 20; 

const wallMat = new CANNON.Material();
const diceMat = new CANNON.Material();
const contactMat = new CANNON.ContactMaterial(wallMat, diceMat, { friction: 0.1, restitution: 0.5 });
world.addContactMaterial(contactMat);

const shape = new CANNON.Box(new CANNON.Vec3(DICE_SIZE/2, DICE_SIZE/2, DICE_SIZE/2));
const diceBody = new CANNON.Body({ mass: 10, shape: shape, material: diceMat, angularDamping: 0.1, linearDamping: 0.1 });
diceBody.position.set(0, 0, 5);
world.addBody(diceBody);

const walls = {
    floor: new CANNON.Body({ mass: 0, material: wallMat }),
    ceiling: new CANNON.Body({ mass: 0, material: wallMat }),
    top: new CANNON.Body({ mass: 0, material: wallMat }),
    bottom: new CANNON.Body({ mass: 0, material: wallMat }),
    left: new CANNON.Body({ mass: 0, material: wallMat }),
    right: new CANNON.Body({ mass: 0, material: wallMat })
};

walls.floor.addShape(new CANNON.Plane());
walls.floor.position.set(0, 0, -DICE_SIZE/2);
walls.ceiling.addShape(new CANNON.Plane());
walls.ceiling.quaternion.setFromEuler(Math.PI, 0, 0);
walls.ceiling.position.set(0, 0, CEILING_HEIGHT);
walls.top.addShape(new CANNON.Plane());
walls.bottom.addShape(new CANNON.Plane());
walls.left.addShape(new CANNON.Plane());
walls.right.addShape(new CANNON.Plane());

Object.values(walls).forEach(w => world.addBody(w));

// --- CONTROLS ---
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -2); 
let isDragging = false;
let lastPos = new THREE.Vector3();
let dragVelocity = new THREE.Vector3();

function getNormalizedMouse(e) {
    const rect = container.getBoundingClientRect();
    const clientX = e.clientX || e.touches?.[0]?.clientX;
    const clientY = e.clientY || e.touches?.[0]?.clientY;
    if (clientX === undefined) return null;
    return {
        x: ((clientX - rect.left) / container.clientWidth) * 2 - 1,
        y: -((clientY - rect.top) / container.clientHeight) * 2 + 1
    };
}

let sensorsEnabled = false;
function enableSensors() {
    if (sensorsEnabled) return;
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        DeviceMotionEvent.requestPermission().then(r => { if(r==='granted'){ window.addEventListener('devicemotion', handleShake); sensorsEnabled = true; } }).catch(e => console.log(e));
    } else {
        window.addEventListener('devicemotion', handleShake);
        sensorsEnabled = true;
    }
}

function handleStart(e) {
    enableSensors();
    const m = getNormalizedMouse(e);
    if (!m) return;
    raycaster.setFromCamera(m, camera);
    if (raycaster.intersectObject(diceMesh).length > 0) {
        isDragging = true;
        diceBody.wakeUp();
        diceBody.velocity.set(0,0,0);
        diceBody.angularVelocity.set(0,0,0);
        raycaster.ray.intersectPlane(dragPlane, lastPos);
    }
}

function handleMove(e) {
    if (!isDragging) return;
    const m = getNormalizedMouse(e);
    if (!m) return;
    raycaster.setFromCamera(m, camera);
    const target = new THREE.Vector3();
    raycaster.ray.intersectPlane(dragPlane, target);
    if (target) {
        if (target.z > CEILING_HEIGHT - 2) target.z = CEILING_HEIGHT - 2;
        diceBody.position.set(target.x, target.y, target.z > 2 ? target.z : 2);
        diceBody.velocity.set(0,0,0);
        dragVelocity.subVectors(target, lastPos).multiplyScalar(1/0.016);
        lastPos.copy(target);
    }
}

function handleEnd() {
    if (isDragging) {
        isDragging = false;
        diceBody.velocity.set(dragVelocity.x * THROW_FORCE, dragVelocity.y * THROW_FORCE, 0);
        diceBody.angularVelocity.set(-dragVelocity.y, dragVelocity.x, Math.random()*5);
    }
}

window.addEventListener('mousedown', handleStart);
window.addEventListener('mousemove', handleMove);
window.addEventListener('mouseup', handleEnd);
window.addEventListener('touchstart', handleStart, {passive: false});
window.addEventListener('touchmove', handleMove, {passive: false});
window.addEventListener('touchend', handleEnd);

// --- SHAKE ---
let lastAcc = { x: 0, y: 0, z: 0 };
function handleShake(e) {
    if (isDragging) return;
    const acc = e.accelerationIncludingGravity; if (!acc) return;
    const deltaX = (acc.x - lastAcc.x);
    const deltaY = (acc.y - lastAcc.y);
    const deltaZ = (acc.z - lastAcc.z);
    const magnitude = Math.sqrt(deltaX*deltaX + deltaY*deltaY + deltaZ*deltaZ);
    const THRESHOLD = 3.0;

    if (magnitude > THRESHOLD) {
        diceBody.wakeUp();
        diceBody.velocity.x += -deltaX * SHAKE_MULTIPLIER;
        diceBody.velocity.y += deltaY * SHAKE_MULTIPLIER;
        const zForce = Math.min(Math.abs(deltaZ) * 2.0, 20);
        diceBody.velocity.z += zForce;
        diceBody.angularVelocity.x += deltaY * 1.5; 
        diceBody.angularVelocity.y += deltaX * 1.5; 
        diceBody.angularVelocity.z += (Math.random() - 0.5) * magnitude;
    }
    lastAcc = { x: acc.x, y: acc.y, z: acc.z };
}

// --- UPDATE ---
let currentWidth = 10;
let currentHeight = 10;
function updatePhysicsWalls() {
    const dist = camera.position.z;
    const vFOV = THREE.MathUtils.degToRad(camera.fov);
    currentHeight = 2 * Math.tan(vFOV / 2) * dist;
    currentWidth = currentHeight * camera.aspect;
    const h_w = currentWidth / 2;
    const h_h = currentHeight / 2;

    walls.top.position.set(0, h_h, 0);
    walls.top.quaternion.setFromEuler(Math.PI / 2, 0, 0); 
    walls.bottom.position.set(0, -h_h, 0);
    walls.bottom.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    walls.left.position.set(-h_w, 0, 0);
    walls.left.quaternion.setFromEuler(0, Math.PI / 2, 0);
    walls.right.position.set(h_w, 0, 0);
    walls.right.quaternion.setFromEuler(0, -Math.PI / 2, 0);

    renderer.setSize(container.clientWidth, container.clientHeight);
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
}
window.addEventListener('resize', updatePhysicsWalls);
setTimeout(updatePhysicsWalls, 100);

const timeStep = 1 / 60;
function animate() {
    requestAnimationFrame(animate);
    
    if (!isDragging) {
        world.step(timeStep);
        const v = diceBody.velocity;
        const speed = v.length();
        if (speed > MAX_VELOCITY) {
            v.scale(MAX_VELOCITY / speed, v);
        }
        if (
            Math.abs(diceBody.position.x) > currentWidth || 
            Math.abs(diceBody.position.y) > currentHeight || 
            Math.abs(diceBody.position.z) > 50
        ) {
            diceBody.position.set(0, 0, 5);
            diceBody.velocity.set(0, 0, 0);
            diceBody.angularVelocity.set(0, 0, 0);
        }
    }

    diceMesh.position.copy(diceBody.position);
    diceMesh.quaternion.copy(diceBody.quaternion);
    renderer.render(scene, camera);
}
animate();
