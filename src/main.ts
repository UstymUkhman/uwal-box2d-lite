import * as UWAL from "uwal/core";
import * as Utils from "uwal/utils";
import LogoTexture from "/logo.jpg";
import BallTexture from "/ball.png";
import Fragment from "./Texture.wgsl?raw";
import { FlatMaterial } from "uwal/materials";
import { ShapeVertex, ShapeVertexInstance, ColorMap } from "uwal/shaders";

let Renderer: UWAL.RenderStage;

try
{
    const scene = document.getElementById("scene") as HTMLCanvasElement;
    Renderer = new (await UWAL.Renderer(scene, "Box2D-Lite"));
}
catch (error)
{
    alert(error);
}

const Scene = new UWAL.Scene();
const Camera = new UWAL.Camera2D();
const Pipeline = new Renderer.Pipeline();

const Matrix = Utils.MathUtils.Mat3.create();
const Transform = new Float32Array([0, 0, 0]);
const Translation = Utils.MathUtils.Vec2.create();
let Physics: any, Ball: UWAL.Shape, Box: UWAL.Shape;

const BOXES = 400, DEG_45 = Utils.MathUtils.HPI / 2;
let MIN_BALL: number, raf: number, splitBoxes = false;
let HALF_WIDTH: number, HALF_HEIGHT: number, SCALE: number;

const Texture = new (await Utils.Texture(Renderer, UWAL.Device));
const module = Pipeline.CreateShaderModule([ShapeVertexInstance, Fragment]);
Renderer.CreatePassDescriptor(Renderer.CreateColorAttachment(new Utils.Color(0x19334c)));

const DT = 1 / await new Promise<number>(resolve =>
{
    const times: number[] = [];

    const step = (time: number) => {
        times.unshift(time);

        if (10 < times.length)
        {
            const fps = time - times.pop()!;
            resolve(Math.round(1e4 / fps));
            cancelAnimationFrame(raf);
        }

        raf = requestAnimationFrame(step);
    };

    let raf = requestAnimationFrame(step);
});

function CreateBall(Geometry: UWAL.ShapeGeometry, Pipeline: UWAL.RenderPipeline, resources: unknown[], bindings: number[])
{
    Scene.Add(Ball = new UWAL.Shape(Geometry));
    Ball.SetRenderPipeline(Pipeline, resources, bindings);
    Physics.addCircle(1, 256, 0, 0, 0, 1);
    ResetBall();
}

function MapBodyTransform([x, y, rotation]: Float32Array | number[])
{
    Transform[0] = HALF_WIDTH  + x * SCALE;
    Transform[1] = HALF_HEIGHT - y * SCALE;
    Transform[2] = -rotation;
    return Transform;
}

function ResetBall()
{
    const x = Utils.MathUtils.Random(-4, 4);
    const y = Utils.MathUtils.Random(10, 25);
    const a = Utils.MathUtils.Random(-20, 20);
    const r = Utils.MathUtils.Random(Math.PI * 2);
    const o = Utils.MathUtils.Random(y) * Math.sign(x);

    Physics.setBodyX(0, x);
    Physics.setBodyY(0, 20);
    Physics.setBodyRotation(0, r);
    Physics.setBodyAngularVelocity(0, a);
    Physics.setBodyVelocity(0, x - o, -y);
}

async function CreateWalls()
{
    const Material = new FlatMaterial(Renderer, {
        shader: [ShapeVertex, ColorMap],
        colorMap: true
    });

    const Geometry = new UWAL.ShapeGeometry({
        radius: SCALE,
        segments: 32
    });

    const FlatPipeline = Material.Pipeline;

    await Material.AddPipeline({ vertex: { buffers: [
        Geometry.GetPositionBufferLayout(FlatPipeline),
        Geometry.GetUVBufferLayout(FlatPipeline)
    ]}});

    const texture = await Texture.CopyImageToTexture(
        await Texture.CreateImageBitmap(BallTexture),
        { create: true, mipmaps: false }
    );

    const W = Renderer.CanvasSize[0] / SCALE / 2;
    const H = Renderer.CanvasSize[1] / SCALE;
    const S = new Float32Array([0.5, H]);
    const X = W + 0.5, Y = H / -2 - 0.5;

    MapBodyTransform([X, 0, 0]);
    const RightWall = new UWAL.Shape(Geometry);
    RightWall.TransformationOrder = "TSR";
    RightWall.Rotation = Transform[2];
    RightWall.Position = Transform;
    RightWall.Scaling = S;

    MapBodyTransform([-X, 0, 0]);
    const LeftWall = new UWAL.Shape(Geometry);
    LeftWall.TransformationOrder = "TSR";
    LeftWall.Rotation = Transform[2];
    LeftWall.Position = Transform;
    LeftWall.Scaling = S;

    S.set([W, 0.5]);
    MapBodyTransform([0, Y, 0]);
    const Ground = new UWAL.Shape(Geometry);
    Ground.TransformationOrder = "TSR";
    Ground.Rotation = Transform[2];
    Ground.Position = Transform;
    Ground.Scaling = S;

    const resources = [Camera.MatrixBuffer!, Material.ColorBuffer!, texture, Texture.CreateSampler()];
    const { CAMERA_MATRIX, COLOR, COLOR_MAP, COLOR_MAP_SAMPLER } = UWAL.BINDINGS;
    const bindings = [CAMERA_MATRIX, COLOR, COLOR_MAP, COLOR_MAP_SAMPLER];

    RightWall.SetRenderPipeline(FlatPipeline, resources, bindings);
    LeftWall.SetRenderPipeline(FlatPipeline, resources, bindings);
    Ground.SetRenderPipeline(FlatPipeline, resources, bindings);
    CreateBall(Geometry, FlatPipeline, resources, bindings);

    Physics.addBox(1, H * 2, Infinity,  X, 10, 0, 1);
    Physics.addBox(1, H * 2, Infinity, -X, 10, 0, 1);
    Physics.addBox(W * 2, 1, Infinity,  0,  Y, 0, 1);

    Scene.Add([LeftWall, Ground, RightWall]);
}

async function CreateBoxes()
{
    const size = Math.floor(Math.sqrt(BOXES));
    let m = Math.min(...Renderer.CanvasSize);
    let radius = m / Math.SQRT2 / size | 0;
    let s = radius / Math.SQRT2 * 2.0;
    let w = Renderer.CanvasSize[0];
    let side = s * size;

    if (w * 0.8 < side)
    {
        s *= 0.8;
        radius *= 0.8;
        side = s * size;
    }

    const { cells, buffer } = Pipeline.CreateUniformBuffer("cells");
    const Geometry = new UWAL.ShapeGeometry({ radius });
    MIN_BALL = Renderer.CanvasSize[1] - SCALE - side;
    Box = new UWAL.Shape(Geometry);

    await Renderer.AddPipeline(Pipeline, {
        fragment: Pipeline.CreateFragmentState(module),
        vertex: Pipeline.CreateVertexState(module, "vertexUV", [
            Geometry.GetPositionBufferLayout(Pipeline),
            Pipeline.CreateVertexBufferLayout("uv", "vertexUV"),
            Geometry.GetInstanceBufferLayout(Pipeline, "vertexUV")
        ])
    });

    const texture = await Texture.CopyImageToTexture(
        await Texture.CreateImageBitmap(LogoTexture),
        { create: true, mipmaps: false }
    );

    Box.SetRenderPipeline(Pipeline, [
        Texture.CreateSampler({ filter: "nearest" }),
        Camera.MatrixBuffer!,
        buffer, texture
    ], [
        0, UWAL.BINDINGS.CAMERA_MATRIX, 1
    ]);

    Geometry.AddUVBuffer(Pipeline, new Float32Array([
        1.0, 0.0, 0.5, 0.5,
        0.0, 0.0, 0.5, 0.5,
        0.0, 1.0, 0.5, 0.5,
        1.0, 1.0, 0.5, 0.5,
        1.0, 0.0, 0.5, 0.5
    ]));

    Scene.Add(Box);
    cells.set([size]);
    Box.AddInstanceBuffer(BOXES);
    Pipeline.WriteBuffer(buffer, cells);

    w = HALF_WIDTH - side / 2 + s / 2;
    const S = radius / SCALE * Math.SQRT2;
    const h = Renderer.CanvasSize[1] - s / 2;

    for (let b = BOXES; b--; )
    {
        let x = b % size, y = b / size | 0;
        x = w + x * s, y = h - y * s;

        Physics.addBox(
            S,
            S,
            1,
            (x - HALF_WIDTH) / SCALE,
            (y - HALF_HEIGHT) / -SCALE,
            0,
            1
        );
    }
}

function ResizeCanvas()
{
    Renderer.SetCanvasSize(innerWidth, innerHeight);
    const [w, h] = Camera.Size = Renderer.CanvasSize;

    HALF_WIDTH  =     w * 0.5;
    HALF_HEIGHT =     h * 0.5;
    SCALE = HALF_HEIGHT * 0.1;

    if (!Box) return;

    Box.Destroy();
    Physics.reset();

    Scene.Children.splice(0);
    cancelAnimationFrame(raf);

    while (Renderer.Pipelines.length)
        Renderer.RemovePipeline(Renderer.Pipelines[0]);

    CreateWalls().then(() => CreateBoxes().then(Render.bind(null, void 0)));
}

function Render(time?: number)
{
    Physics.step(DT);
    const { Mat3 } = Utils.MathUtils;

    Transform[0] = Physics.getBodyX(0);
    Transform[1] = Physics.getBodyY(0);
    Transform[2] = Physics.getBodyRotation(0);

    MapBodyTransform(Transform);
    Ball.Position = Transform;
    Ball.Rotation = Transform[2];

    if (splitBoxes || !time)
    {
        for (let b = 4, l = BOXES + 4; b < l; b++)
        {
            Transform[0] = Physics.getBodyX(b);
            Transform[1] = Physics.getBodyY(b);
            Transform[2] = Physics.getBodyRotation(b);

            MapBodyTransform(Transform);
            Translation[0] = Transform[0];
            Translation[1] = Transform[1];

            Mat3.identity(Matrix);
            Mat3.translate(Matrix, Translation, Matrix);
            Mat3.rotate(Matrix, Transform[2] + DEG_45, Matrix);
            Box.SetInstanceMatrix(Matrix, b - 4, false);
        }
    }

    splitBoxes ||= MIN_BALL < Ball.Position[1];
    raf = requestAnimationFrame(Render);
    Box.UpdateInstanceBuffer();
    Renderer.Render(Scene);
}

WebAssembly.instantiateStreaming(fetch("./box2d_lite.wasm"))
    .then(({ instance: { exports: Engine } }) =>
{
    ResizeCanvas();
    Physics = Engine;
    Physics.init(0, -10, 30);
    Scene.AddMainCamera(Camera);
    Camera.SetRenderPipeline(Pipeline);

    addEventListener("click", ResetBall, false);
    addEventListener("keydown", ResetBall, false);
    addEventListener("resize", ResizeCanvas, false);
    CreateWalls().then(() => CreateBoxes().then(Render.bind(null, void 0)));
});
