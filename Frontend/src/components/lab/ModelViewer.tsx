"use client";

import { useEffect, useRef, useState } from "react";
import { Box, RotateCcw, Rotate3d, Waypoints } from "lucide-react";
import { Spinner } from "../ui";

type Controls = { reset: () => void; wire: (on: boolean) => void; spin: (on: boolean) => void };

// Shows an STL, PLY or OBJ file in 3D: drag to rotate, scroll to zoom, right-drag to move.
// The 3D library is loaded only when a viewer is opened, so the rest of the site stays light.
export default function ModelViewer({ url, ext, height = 440 }: { url: string; ext: string; height?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef<Controls | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [wire, setWire] = useState(false);
  const [spin, setSpin] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let stop = () => {};

    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const res = await fetch(url);
        if (!res.ok) throw new Error("The file could not be loaded.");
        const buffer = await res.arrayBuffer();
        if (disposed) return;

        let object: import("three").Object3D;
        if (ext === "stl") {
          const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js");
          object = new THREE.Mesh(new STLLoader().parse(buffer));
        } else if (ext === "ply") {
          const { PLYLoader } = await import("three/examples/jsm/loaders/PLYLoader.js");
          object = new THREE.Mesh(new PLYLoader().parse(buffer));
        } else {
          const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
          object = new OBJLoader().parse(new TextDecoder().decode(buffer));
        }

        const materials: import("three").Material[] = [];
        object.traverse((o) => {
          const mesh = o as import("three").Mesh;
          if (!mesh.isMesh) return;
          // STL files often carry empty (0,0,0) normals, which would render black, so they are always rebuilt from the triangles.
          if (ext === "stl" || !mesh.geometry.getAttribute("normal")) mesh.geometry.computeVertexNormals();
          const colored = Boolean(mesh.geometry.getAttribute("color"));
          const m = new THREE.MeshStandardMaterial({ color: colored ? 0xffffff : 0xe6d7b4, vertexColors: colored, metalness: 0.08, roughness: 0.5, side: THREE.DoubleSide });
          mesh.material = m;
          materials.push(m);
        });

        // Put the model at the centre and fit the camera to it. Dental scans are Z-up.
        const box = new THREE.Box3().setFromObject(object);
        const centre = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        object.position.sub(centre);
        const radius = Math.max(size.x, size.y, size.z) || 1;

        const scene = new THREE.Scene();
        scene.add(object);
        const camera = new THREE.PerspectiveCamera(38, 1, radius / 100, radius * 50);
        camera.up.set(0, 0, 1);
        const home = () => {
          camera.position.set(radius * 1.5, -radius * 1.7, radius * 1.1);
          controls.target.set(0, 0, 0);
          controls.update();
        };
        scene.add(camera);
        camera.add(new THREE.HemisphereLight(0xffffff, 0x3a2a4a, 1.15)); // lights follow the camera, so the model is always lit
        const key = new THREE.DirectionalLight(0xffffff, 1.6);
        key.position.set(1, 1, 2);
        camera.add(key);

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        el.appendChild(renderer.domElement);
        renderer.domElement.style.display = "block";
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.autoRotateSpeed = 2.2;
        home();

        const resize = () => {
          const w = el.clientWidth || 600;
          const h = el.clientHeight || height;
          renderer.setSize(w, h, false);
          renderer.domElement.style.width = "100%";
          renderer.domElement.style.height = "100%";
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();
        const ro = new ResizeObserver(resize);
        ro.observe(el);

        let raf = 0;
        const loop = () => {
          raf = requestAnimationFrame(loop);
          controls.update();
          renderer.render(scene, camera);
        };
        loop();

        ctl.current = {
          reset: home,
          wire: (on) => materials.forEach((m) => ((m as import("three").MeshStandardMaterial).wireframe = on)),
          spin: (on) => (controls.autoRotate = on),
        };
        stop = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          controls.dispose();
          object.traverse((o) => (o as import("three").Mesh).geometry?.dispose?.());
          materials.forEach((m) => m.dispose());
          renderer.dispose();
          renderer.domElement.remove();
        };
        if (disposed) stop();
        else setStatus("ready");
      } catch (e) {
        if (!disposed) {
          setMessage(e instanceof Error ? e.message : "This file could not be shown.");
          setStatus("error");
        }
      }
    })();

    return () => {
      disposed = true;
      ctl.current = null;
      stop();
    };
  }, [url, ext, height]);

  return (
    <div className="viewer" style={{ height }}>
      <div ref={host} className="viewer-canvas" />
      {status === "loading" ? (
        <div className="viewer-overlay">
          <Spinner />
          <span>Loading the 3D model…</span>
        </div>
      ) : null}
      {status === "error" ? (
        <div className="viewer-overlay">
          <Box size={28} />
          <span>{message}</span>
        </div>
      ) : null}
      {status === "ready" ? (
        <div className="viewer-tools">
          <button type="button" className="icon-btn" title="Reset the view" aria-label="Reset the view" onClick={() => ctl.current?.reset()}>
            <RotateCcw size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            data-on={spin}
            title="Turn the model automatically"
            aria-label="Turn the model automatically"
            aria-pressed={spin}
            onClick={() => {
              setSpin(!spin);
              ctl.current?.spin(!spin);
            }}
          >
            <Rotate3d size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            data-on={wire}
            title="Show the mesh"
            aria-label="Show the mesh"
            aria-pressed={wire}
            onClick={() => {
              setWire(!wire);
              ctl.current?.wire(!wire);
            }}
          >
            <Waypoints size={16} />
          </button>
        </div>
      ) : null}
      {status === "ready" ? <span className="viewer-hint">Drag to rotate · scroll to zoom · right-drag to move</span> : null}
    </div>
  );
}
