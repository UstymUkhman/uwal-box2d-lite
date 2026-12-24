import * as UWAL from "uwal";
import LogoTexture from "/logo.jpg";
import BallTexture from "/ball.png";
// import * as UWAL from "uwal/core";
// import * as Utils from "uwal/utils";
import Fragment from "./Texture.wgsl?raw";
import { FlatMaterial } from "uwal/materials";
import { ShapeVertex, ShapeVertexInstance, ColorMap } from "uwal/shaders";

// TODO: Expose this awaited instance type for both stages:
let Renderer: InstanceType<Awaited<ReturnType<typeof UWAL.Renderer>>>;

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

const Matrix = UWAL.MathUtils.Mat3.create();
const Transform = new Float32Array([0, 0, 0]);
const Translation = UWAL.MathUtils.Vec2.create();

// TODO: Add optional `Device` parameter when
// `Texture` is instantiated via `Utils.Texture`.
const Texture = new (await UWAL.Texture(Renderer));
let Physics: any, Ball: UWAL.Shape, Box: UWAL.Shape;

const BOXES = 400, DT = 1 / 60, DEG_45 = UWAL.MathUtils.HPI / 2;
let HALF_WIDTH: number, HALF_HEIGHT: number, SCALE: number, raf: number;

const module = Pipeline.CreateShaderModule([ShapeVertexInstance, Fragment]);
// TODO: Fix internal `clearValue` "instanceof" type check for the `Color` instance:
Renderer.CreatePassDescriptor(Renderer.CreateColorAttachment((new UWAL.Color(0x19334c)).rgba));

function CreateBall(Geometry: UWAL.ShapeGeometry, Pipeline: UWAL.RenderPipeline, resources: number[], bindings: number[])
{
    Physics.addCircle(1, 256, 0, 0, 0, 1);
    Scene.Add(Ball = new UWAL.Shape(Geometry));
    Ball.SetRenderPipeline(Pipeline, resources, bindings);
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
    const x = UWAL.MathUtils.Random(-4, 4);
    const y = UWAL.MathUtils.Random(10, 25);
    const a = UWAL.MathUtils.Random(-20, 20);
    const r = UWAL.MathUtils.Random(Math.PI * 2);
    const o = UWAL.MathUtils.Random(y) * Math.sign(x);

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

    // TODO: Fix "protected" `Material.Pipeline` and
    // `GetVertexEntry` & `GetFragmentEntry` getters.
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
    const X = W + 0.5, Y = H / -2 - 0.5;

    const [rwx, rwy, rwr] = MapBodyTransform([ X, 0, 0]);
    const [lwx, lwy, lwr] = MapBodyTransform([-X, 0, 0]);
    const [ gx,  gy,  gr] = MapBodyTransform([ 0, Y, 0]);

    const RightWall = new UWAL.Shape(Geometry);
    RightWall.TransformationOrder = "TSR";
    RightWall.Position = [rwx, rwy];
    RightWall.Scaling = [0.5, H];
    RightWall.Rotation = rwr;

    const LeftWall = new UWAL.Shape(Geometry);
    LeftWall.TransformationOrder = "TSR";
    LeftWall.Position = [lwx, lwy];
    LeftWall.Scaling = [0.5, H];
    LeftWall.Rotation = lwr;

    const Ground = new UWAL.Shape(Geometry);
    Ground.TransformationOrder = "TSR";
    Ground.Position = [gx, gy];
    Ground.Scaling = [W, 0.5];
    Ground.Rotation = gr;

    const resources = [Camera.MatrixBuffer, Material.ColorBuffer, texture, Texture.CreateSampler()];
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
        Camera.MatrixBuffer,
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

    CreateWalls().then(() => CreateBoxes().then(Render));
}

function Render()
{
    Physics.step(DT);
    const { Mat3 } = UWAL.MathUtils;

    Transform[0] = Physics.getBodyX(0);
    Transform[1] = Physics.getBodyY(0);
    Transform[2] = Physics.getBodyRotation(0);

    MapBodyTransform(Transform);
    Ball.Position = Transform;
    Ball.Rotation = Transform[2];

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
    CreateWalls().then(() => CreateBoxes().then(Render));
});
