@group(0) @binding(0) var Texture: texture_2d<f32>;
@group(0) @binding(1) var<uniform> cells: u32;
@group(0) @binding(2) var Sampler: sampler;

@fragment fn fragment(
    @location(1) uv: vec2f,
    @location(2) @interpolate(flat, either) instance: u32
) -> @location(0) vec4f
{
    let tile = cells * cells - instance - 1u;
    let xy = vec2f(f32(tile % cells), f32(tile / cells));
    return textureSample(Texture, Sampler, (xy + uv) / f32(cells));
}
