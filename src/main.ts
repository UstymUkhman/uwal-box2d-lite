import * as UWAL from "uwal/core";
import * as Utils from "uwal/utils";
import LogoTexture from "/logo.jpg";
import BallTexture from "/ball.png";
import Fragment from "./Texture.wgsl?raw";
import { FlatMaterial } from "uwal/materials";
import { ShapeVertex, ShapeVertexInstance, ColorMap } from "uwal/shaders";

Promise.all([
    UWAL.Renderer(document.getElementById("scene") as HTMLCanvasElement, "Box2D-Lite"),
    WebAssembly.instantiateStreaming(fetch("./box2d_lite.wasm"))
]).then(async ([RenderStage, { instance: { exports: Engine } }]) =>
{
    const Scene    = new UWAL.Scene();
    const Renderer = new RenderStage();
    const Camera   = new UWAL.Camera2D();
    const Pipeline = new Renderer.Pipeline();

    const Transform   = new Float32Array([0, 0, 0]);
    const Translation = Utils.MathUtils.Vec2.create();
    const Matrix      = Utils.MathUtils.Mat3.create();

    const BOXES = 400, DEG_45 = Utils.MathUtils.HPI / 2;
    let DT: number, MIN_BALL: number, Material: FlatMaterial;
    let HALF_WIDTH: number, HALF_HEIGHT: number, SCALE: number;
    let Physics: any = Engine, Ball: UWAL.Shape, Box: UWAL.Shape;
    const Texture = new (await Utils.Texture(Renderer, UWAL.Device));

    let ballTexture: any, ballSampler: any, logoTexture: any, logoSampler: any;
    const module = Pipeline.CreateShaderModule([ShapeVertexInstance, Fragment]);
    let splitBoxes = false, cellsBuffer: any, dtt: number, raf: number, resize = 0;

    Renderer.CreatePassDescriptor(Renderer.CreateColorAttachment(new Utils.Color(0x19334c)));

    function CreateBall(Geometry: UWAL.ShapeGeometry, Pipeline: UWAL.RenderPipeline, resources: any[], bindings: number[])
    {
        Scene.Add(Ball = new UWAL.Shape(Geometry));
        Ball.SetRenderPipeline(Pipeline, resources, bindings);
        Physics.addCircle(1, 100, 0, 0, 0, 0.2);
        ResetBall();
    }

    function MapBodyTransform([x, y, rotation]: Float32Array | number[])
    {
        Transform[0] = HALF_WIDTH  + x * SCALE;
        Transform[1] = HALF_HEIGHT - y * SCALE;
        Transform[2] = -rotation;
        return Transform;
    }

    async function ResizeCanvas(): Promise<unknown>
    {
        clearTimeout(dtt);

        if (!resize) resize--;
        else return resize++;

        Renderer.SetCanvasSize(innerWidth, innerHeight);
        const [w, h] = Camera.Size = Renderer.CanvasSize;
        Texture.CreateMultisampleTexture();

        HALF_WIDTH  =     w * 0.5;
        HALF_HEIGHT =     h * 0.5;
        SCALE = HALF_HEIGHT * 0.1;

        if (!Box) return resize++;

        Scene.Children.forEach((Child, c) =>
            c && (Child as UWAL.Shape).Destroy()
        );

        while (Renderer.Pipelines.length)
            Renderer.RemovePipeline(Renderer.Pipelines[0]);

        cancelAnimationFrame(raf);
        Scene.Children.splice(1);
        cellsBuffer.destroy();
        splitBoxes = false;
        !++resize && Run();
        Physics.reset();
    }

    async function SetPhysicsDelta()
    {
        DT = 1 / Utils.MathUtils.Clamp(await new Promise<number>(resolve =>
        {
            const times: number[] = [];

            const step = (time: number) => {
                times.unshift(time);

                if (30 < times.length)
                {
                    const fps = time - times.pop()!;
                    resolve(Math.round(3e4 / fps));
                    return cancelAnimationFrame(raf);
                }

                raf = requestAnimationFrame(step);
            };

            let raf = requestAnimationFrame(step);
        }), 30, 240);
    }

    async function CreateTextures()
    {
        logoSampler = Texture.CreateSampler({ filter: "nearest" });
        const options = { create: true, mipmaps: false };
        ballSampler = Texture.CreateSampler();

        ballTexture = await Texture.CopyImageToTexture(
            await Texture.CreateImageBitmap(BallTexture),
            options
        );

        logoTexture = await Texture.CopyImageToTexture(
            await Texture.CreateImageBitmap(LogoTexture),
            options
        );
    }

    function Render(time: number)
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

    async function CreateWalls()
    {
        const W = Renderer.CanvasSize[0] / SCALE / 2;
        const H = Renderer.CanvasSize[1] / SCALE;
        const X = W + 0.5, Y = H / -2 - 0.5;

        Material?.ColorBuffer?.destroy();

        Material = new FlatMaterial(Renderer, {
            shader: [ShapeVertex, ColorMap],
            colorMap: true
        });

        const Geometry = new UWAL.ShapeGeometry({
            radius: SCALE,
            segments: 32
        });

        await Material.AddPipeline({ vertex: { buffers: [
            Geometry.GetPositionBufferLayout(Material.Pipeline),
            Geometry.GetUVBufferLayout(Material.Pipeline)
        ]}});

        const [rwx, rwy, rwr] = MapBodyTransform([ X, 0, 0]);
        const [lwx, lwy, lwr] = MapBodyTransform([-X, 0, 0]);
        const [ gx,  gy,  gr] = MapBodyTransform([ 0, Y, 0]);

        const RightWall = new UWAL.Shape(Geometry);
        RightWall.Position = [rwx, rwy];
        RightWall.Scaling = [0.5, H];
        RightWall.Rotation = rwr;

        const LeftWall = new UWAL.Shape(Geometry);
        LeftWall.Position = [lwx, lwy];
        LeftWall.Scaling = [0.5, H];
        LeftWall.Rotation = lwr;

        const Ground = new UWAL.Shape(Geometry);
        Ground.Position = [gx, gy];
        Ground.Scaling = [W, 0.5];
        Ground.Rotation = gr;

        const resources = [Camera.MatrixBuffer!, Material.ColorBuffer!, ballTexture, ballSampler];
        const { CAMERA_MATRIX, COLOR, COLOR_MAP, COLOR_MAP_SAMPLER } = UWAL.BINDINGS;
        const bindings = [CAMERA_MATRIX, COLOR, COLOR_MAP, COLOR_MAP_SAMPLER];

        RightWall.SetRenderPipeline(Material.Pipeline, resources, bindings);
        LeftWall.SetRenderPipeline(Material.Pipeline, resources, bindings);
        Ground.SetRenderPipeline(Material.Pipeline, resources, bindings);
        CreateBall(Geometry, Material.Pipeline, resources, bindings);

        Physics.addBox(1, H * 2, Infinity,  X, 10, 0, 0.2);
        Physics.addBox(1, H * 2, Infinity, -X, 10, 0, 0.2);
        Physics.addBox(W * 2, 1, Infinity,  0,  Y, 0, 0.2);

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

        await Renderer.AddPipeline(Pipeline, {
            multisample: Pipeline.CreateMultisampleState(),
            fragment: Pipeline.CreateFragmentState(module),
            vertex: Pipeline.CreateVertexState(module, "vertexUV", [
                Geometry.GetPositionBufferLayout(Pipeline, "vertexUV"),
                Pipeline.CreateVertexBufferLayout("uv", "vertexUV"),
                Geometry.GetInstanceBufferLayout(Pipeline, "vertexUV")
            ])
        });

        MIN_BALL = Renderer.CanvasSize[1] - SCALE - side;
        Box = new UWAL.Shape(Geometry);

        Box.SetRenderPipeline(Pipeline,
            [Camera.MatrixBuffer!, logoTexture, buffer, logoSampler],
            [UWAL.BINDINGS.CAMERA_MATRIX, 0]
        );

        Geometry.AddUVBuffer(Pipeline, new Float32Array([
            1.0, 0.0, 0.5, 0.5,
            0.0, 0.0, 0.5, 0.5,
            0.0, 1.0, 0.5, 0.5,
            1.0, 1.0, 0.5, 0.5,
            1.0, 0.0, 0.5, 0.5
        ]));

        Scene.Add(Box);
        cells.set([size]);
        cellsBuffer = buffer;
        Box.AddInstanceBuffer(BOXES);

        w = HALF_WIDTH - side / 2 + s / 2;
        Pipeline.WriteBuffer(buffer, cells);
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
                0.2
            );
        }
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

    function Run()
    {
        (resize = 1) && CreateWalls().then(() => CreateBoxes().then(() =>
        {
            if (1 < resize) return !(resize = 0) && ResizeCanvas();
            dtt = setTimeout(SetPhysicsDelta, 500);
            Render(resize = 0);
        }));
    }

    addEventListener("resize", ResizeCanvas, false);
    addEventListener("keydown", ResetBall, false);
    addEventListener("click", ResetBall, false);

    Camera.SetRenderPipeline(Pipeline);
    Scene.AddMainCamera(Camera);
    Physics.init(0, -10, 10);

    await SetPhysicsDelta();
    await CreateTextures();
    await ResizeCanvas();

    Run();
})
    .catch(alert);
