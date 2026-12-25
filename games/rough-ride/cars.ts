// The cars. Each level decides which one you drive. Units are metres, y up, relative to the middle of the car.

export type CarId = "pickup" | "bike" | "monster" | "hauler" | "rocket" | "hotrod" | "bus" | "tank" | "limo" | "house" | "cart" | "trike" | "couch" | "moon" | "unicycle";

export interface CarDef {
    id: CarId;
    name: string;
    wheels: { x: number; y: number; r: number }[];
    /** Solid bodywork as convex shapes; the first one carries the weight. */
    hull: { pts: [number, number][]; density: number }[];
    /** The driver's head: the one thing that must never touch anything hard. */
    head: { x: number; y: number; r: number };
    wheelDensity: number;
    accel: number; // m/s² at full throttle
    top: number; // m/s
    grip: number;
    /** Suspension: how stiff (Hz) and how quickly it stops bouncing (0–1). */
    springHz: number;
    springDamp: number;
    air: number; // mid-air rotation, rad/s²
    boost?: number; // rocket thrust, m/s²
    /**
     * One-wheelers: how hard (rad/s²) the rider can lean to stay upright. Gas
     * leans forward, brake leans back; push too far and gravity wins.
     */
    balance?: number;
}

const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export const CARS: CarDef[] = [
    {
        id: "pickup", name: "Pickup",
        wheels: [{ x: -1.02, y: -0.6, r: 0.56 }, { x: 1.02, y: -0.6, r: 0.56 }],
        hull: [{ pts: box(-1.6, -0.22, 1.6, 0.3), density: 1 }, { pts: [[-0.55, 0.3], [0.8, 0.3], [0.45, 0.85], [-0.4, 0.85]], density: 0.2 }],
        head: { x: 0.05, y: 1.0, r: 0.27 },
        wheelDensity: 0.5, accel: 12.5, top: 15, grip: 1.6, springHz: 2.5, springDamp: 0.35, air: 6.5,
    },
    {
        id: "bike", name: "Dirt Bike",
        wheels: [{ x: -0.8, y: -0.42, r: 0.48 }, { x: 0.8, y: -0.42, r: 0.48 }],
        hull: [{ pts: [[-0.75, 0.05], [-0.3, -0.35], [0.35, -0.35], [0.7, 0.2], [-0.6, 0.25]], density: 1.5 }, { pts: [[-0.35, 0.25], [0.05, 0.25], [0.3, 0.8], [0.02, 0.85]], density: 0.25 }],
        head: { x: 0.2, y: 1.08, r: 0.25 },
        wheelDensity: 0.5, accel: 11, top: 16, grip: 1.7, springHz: 3, springDamp: 0.5, air: 10,
    },
    {
        id: "hauler", name: "Six-Wheeler",
        wheels: [{ x: -1.75, y: -0.42, r: 0.5 }, { x: -0.5, y: -0.42, r: 0.5 }, { x: 1.6, y: -0.42, r: 0.5 }],
        hull: [
            { pts: box(-2.4, -0.2, 2.3, 0.2), density: 1.1 },
            { pts: [[1.0, 0.2], [2.25, 0.2], [2.15, 0.7], [1.7, 1.15], [1.0, 1.15]], density: 0.2 },
            { pts: box(-2.4, 0.2, -2.25, 0.75), density: 0.1 },
        ],
        head: { x: 1.4, y: 1.3, r: 0.25 },
        wheelDensity: 0.5, accel: 9, top: 13, grip: 1.6, springHz: 3.2, springDamp: 0.5, air: 4,
    },
    {
        id: "monster", name: "Monster Truck",
        wheels: [{ x: -1.3, y: -0.75, r: 0.95 }, { x: 1.3, y: -0.75, r: 0.95 }],
        hull: [{ pts: box(-1.7, 0, 1.7, 0.5), density: 1.5 }, { pts: [[-0.75, 0.5], [0.75, 0.5], [0.4, 1.05], [-0.6, 1.05]], density: 0.2 }],
        head: { x: -0.05, y: 1.2, r: 0.27 },
        wheelDensity: 0.4, accel: 12, top: 13, grip: 1.9, springHz: 2, springDamp: 0.3, air: 5,
    },
    {
        id: "rocket", name: "Rocket Car",
        wheels: [{ x: -1.35, y: -0.3, r: 0.45 }, { x: 1.35, y: -0.3, r: 0.42 }],
        hull: [{ pts: [[-1.9, -0.2], [1.5, -0.2], [2.1, -0.05], [1.2, 0.3], [-1.9, 0.4]], density: 1 }, { pts: [[-0.7, 0.35], [0.5, 0.33], [0.2, 0.62], [-0.45, 0.65]], density: 0.2 }],
        head: { x: -0.12, y: 0.78, r: 0.25 },
        wheelDensity: 0.5, accel: 11, top: 18, grip: 1.5, springHz: 3.6, springDamp: 0.5, air: 5, boost: 17,
    },
    {
        id: "hotrod", name: "Hot Rod",
        wheels: [{ x: -1.15, y: -0.3, r: 0.78 }, { x: 1.45, y: -0.66, r: 0.42 }],
        hull: [{ pts: [[-1.5, -0.3], [1.5, -0.4], [1.75, -0.1], [1.6, 0.15], [-1.5, 0.3]], density: 1.1 }, { pts: [[-1.3, 0.28], [-0.15, 0.2], [-0.35, 0.72], [-1.15, 0.72]], density: 0.2 }],
        head: { x: -0.75, y: 0.9, r: 0.26 },
        wheelDensity: 0.45, accel: 14, top: 18, grip: 1.8, springHz: 3, springDamp: 0.4, air: 6,
    },
    {
        id: "bus", name: "School Bus",
        wheels: [{ x: -1.75, y: -0.5, r: 0.52 }, { x: 1.75, y: -0.5, r: 0.52 }],
        hull: [{ pts: box(-2.7, -0.3, 2.6, 0.25), density: 1.1 }, { pts: [[-2.7, 0.25], [2.6, 0.25], [2.35, 1.4], [-2.65, 1.4]], density: 0.22 }],
        head: { x: 1.5, y: 1.55, r: 0.26 },
        wheelDensity: 0.5, accel: 9.5, top: 13.5, grip: 1.6, springHz: 2.4, springDamp: 0.3, air: 5,
    },
    // The odd ones.
    {
        id: "tank", name: "Tank",
        wheels: [-1.45, -0.87, -0.29, 0.29, 0.87, 1.45].map((x) => ({ x, y: -0.45, r: 0.34 })),
        hull: [{ pts: box(-1.85, -0.25, 1.85, 0.3), density: 1.6 }, { pts: [[-0.9, 0.3], [0.7, 0.3], [0.5, 0.75], [-0.75, 0.75]], density: 0.3 }],
        head: { x: -0.15, y: 0.98, r: 0.25 },
        wheelDensity: 0.6, accel: 9, top: 10, grip: 2.2, springHz: 4, springDamp: 0.7, air: 3.5,
    },
    {
        id: "limo", name: "Stretch Limo",
        wheels: [{ x: -2.9, y: -0.42, r: 0.45 }, { x: 2.9, y: -0.42, r: 0.45 }],
        hull: [{ pts: box(-3.6, -0.2, 3.6, 0.25), density: 1 }, { pts: [[-2.6, 0.25], [2.2, 0.25], [1.9, 0.72], [-2.4, 0.72]], density: 0.15 }],
        head: { x: 1.55, y: 0.92, r: 0.25 },
        wheelDensity: 0.5, accel: 11, top: 16, grip: 1.6, springHz: 2.6, springDamp: 0.4, air: 3.5,
    },
    {
        id: "house", name: "House on Wheels",
        wheels: [{ x: -1.25, y: -0.55, r: 0.5 }, { x: 1.25, y: -0.55, r: 0.5 }],
        hull: [{ pts: box(-1.7, -0.3, 1.7, 1.5), density: 0.55 }, { pts: [[-1.9, 1.5], [1.9, 1.5], [0, 2.6]], density: 0.12 }],
        head: { x: 0.85, y: 2.15, r: 0.24 },
        wheelDensity: 0.6, accel: 10, top: 12, grip: 1.7, springHz: 2.4, springDamp: 0.35, air: 4,
    },
    {
        id: "cart", name: "Shopping Cart",
        wheels: [{ x: -0.85, y: -0.55, r: 0.22 }, { x: 0.85, y: -0.55, r: 0.22 }],
        hull: [{ pts: [[-1.05, -0.3], [0.95, -0.3], [1.25, 0.6], [-1.15, 0.6]], density: 0.5 }],
        head: { x: -0.1, y: 0.95, r: 0.26 },
        wheelDensity: 0.7, accel: 12, top: 15, grip: 1.3, springHz: 4, springDamp: 0.6, air: 8,
    },
    {
        id: "trike", name: "Big Wheel",
        wheels: [{ x: 0.85, y: 0.05, r: 1.25 }, { x: -1.4, y: -0.9, r: 0.3 }],
        hull: [{ pts: [[-1.7, -0.75], [0.2, -0.3], [0.2, 0.05], [-1.6, -0.45]], density: 1.4 }, { pts: [[-0.75, -0.45], [-0.3, -0.35], [-0.2, 0.55], [-0.6, 0.55]], density: 0.2 }],
        head: { x: -0.4, y: 0.85, r: 0.25 },
        wheelDensity: 0.35, accel: 12, top: 15, grip: 1.8, springHz: 3, springDamp: 0.5, air: 7,
    },
    {
        id: "couch", name: "Sofa Racer",
        wheels: [{ x: -1.15, y: -0.5, r: 0.3 }, { x: 1.15, y: -0.5, r: 0.3 }],
        hull: [{ pts: box(-1.55, -0.3, 1.55, 0.25), density: 0.9 }, { pts: box(-1.55, 0.25, -1.1, 1.05), density: 0.2 }, { pts: box(1.15, 0.25, 1.55, 0.6), density: 0.2 }],
        head: { x: 0.35, y: 0.75, r: 0.27 },
        wheelDensity: 0.6, accel: 11, top: 14, grip: 1.5, springHz: 3, springDamp: 0.45, air: 6,
    },
    {
        id: "moon", name: "Moon Buggy",
        wheels: [{ x: -1.3, y: -0.55, r: 0.5 }, { x: 0, y: -0.55, r: 0.5 }, { x: 1.3, y: -0.55, r: 0.5 }],
        hull: [{ pts: box(-1.6, -0.2, 1.6, 0.15), density: 1 }],
        head: { x: -0.2, y: 0.62, r: 0.32 },
        wheelDensity: 0.5, accel: 9, top: 13, grip: 1.6, springHz: 1.8, springDamp: 0.3, air: 4,
    },
    {
        id: "unicycle", name: "Unicycle",
        wheels: [{ x: 0, y: -1.0, r: 0.5 }],
        hull: [{ pts: box(-0.22, -0.5, 0.22, 0.75), density: 1 }],
        head: { x: 0.02, y: 1.02, r: 0.26 },
        wheelDensity: 0.6, accel: 4, top: 8, grip: 2, springHz: 6, springDamp: 0.8, air: 5, balance: 8,
    },
];

export const carById = (id: CarId): CarDef => CARS.find((c) => c.id === id)!;
