import * as THREE from "three";

const moduleCache = new Map();

interface ThreeModules {
  STLExporter: {
    new (): {
      parse: (
        object: THREE.Object3D,
        options: { binary: boolean },
      ) => ArrayBuffer;
    };
  };
  GLTFExporter: {
    new (): {
      parse: (
        object: THREE.Object3D,
        onDone: (result: ArrayBuffer | object) => void,
        onError: (error: Error) => void,
        options: {
          binary: boolean;
          trs: boolean;
          onlyVisible: boolean;
          embedImages: boolean;
          includeCustomExtensions: boolean;
          animations: unknown[];
          forceIndices: boolean;
          processPendingMaterials: (
            materials: Map<THREE.Material, THREE.Material>,
          ) => Map<THREE.Material, THREE.Material>;
        },
      ) => void;
    };
  };
}

export const loadThreeModules = async (): Promise<ThreeModules> => {
  try {
    // Check cache first
    if (moduleCache.size > 0) {
      return Object.fromEntries(moduleCache) as unknown as ThreeModules;
    }

    const [{ STLExporter }, { GLTFExporter }] = await Promise.all([
      import("three/examples/jsm/exporters/STLExporter.js"),
      import("three/examples/jsm/exporters/GLTFExporter.js"),
    ]);

    // Store in cache
    moduleCache.set("STLExporter", STLExporter);
    moduleCache.set("GLTFExporter", GLTFExporter);


    return Object.fromEntries(moduleCache) as unknown as ThreeModules;
  } catch (error) {
    console.error("Failed to load Three.js modules:", error);
    throw error;
  }
};

// Asset caching system
const assetCache = new Map();

export const loadModelAsset = async <T>(
  url: string,
  loader: new () => THREE.Loader,
): Promise<T> => {
  if (assetCache.has(url)) {
    return assetCache.get(url) as T;
  }

  return new Promise<T>((resolve, reject) => {
    const newLoader = new loader();
    newLoader.load(
      url,
      (data: unknown) => {
        const asset = data as T;
        assetCache.set(url, asset);
        resolve(asset);
      },
      undefined,
      (error: unknown) =>
        reject(error instanceof Error ? error : new Error(String(error))),
    );
  });
};

// Clear cache when needed (e.g., low memory situations)
export const clearAssetCache = (): void => {
  assetCache.clear();
};
