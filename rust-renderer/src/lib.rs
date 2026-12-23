//! Rust + wgpu + wasm-bindgen fullscreen-triangle GPU renderer matching
//! Continuum's FBMSL uniform contract (resolution, time, fps, offsets, exposure, gamma).
//!
//! Build locally with:
//!   wasm-pack build rust-renderer --target web --release

use bytemuck::{Pod, Zeroable};
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub struct FrameUniforms {
    /// [width, height, time_sec, fps]
    pub meta: [f32; 4],
    /// [x_offset, y_offset, time_offset, frame_offset]
    pub offsets: [f32; 4],
    /// [exposure, gamma, clamp_output, _pad]
    pub tone: [f32; 4],
}

const DEFAULT_WGSL: &str = r#"
struct Uniforms {
  meta: vec4<f32>,
  offsets: vec4<f32>,
  tone: vec4<f32>,
};

@group(0) @binding(0)
var<uniform> u: Uniforms;

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  return vec4<f32>(pos[idx], 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) frag_coord: vec4<f32>) -> @location(0) vec4<f32> {
  let w = max(u.meta.x, 1.0);
  let h = max(u.meta.y, 1.0);
  let px = frag_coord.xy - vec2<f32>(0.5, 0.5);
  let uv = vec2<f32>(px.x / max(w - 1.0, 1.0), px.y / max(h - 1.0, 1.0));
  let scale_x = select(1.0, w / h, w >= h);
  let scale_y = select(1.0, h / w, h > w);
  let x = (2.0 * uv.x - 1.0) * scale_x + u.offsets.x;
  let y = (1.0 - 2.0 * uv.y) * scale_y + u.offsets.y;
  let t = u.meta.z + u.offsets.z;
  let wave = 0.5 + 0.5 * sin(length(vec2<f32>(x, y)) * 12.0 - t * 2.5);
  let col = vec3<f32>(wave * 0.35, 0.25 + 0.65 * wave, 0.9 - 0.3 * wave);
  return vec4<f32>(clamp(col * u.tone.x, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
"#;

#[wasm_bindgen]
pub struct WgpuFieldRenderer {
    device: wgpu::Device,
    queue: wgpu::Queue,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    bind_group_layout: wgpu::BindGroupLayout,
}

#[wasm_bindgen]
impl WgpuFieldRenderer {
    pub async fn create(canvas: HtmlCanvasElement) -> Result<WgpuFieldRenderer, JsValue> {
        let width = canvas.width().max(1);
        let height = canvas.height().max(1);

        let instance = wgpu::Instance::default();
        let surface = instance
            .create_surface(wgpu::SurfaceTarget::Canvas(canvas))
            .map_err(|e| JsValue::from_str(&format!("Surface error: {e}")))?;

        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
            })
            .await
            .ok_or_else(|| JsValue::from_str("No compatible GPU adapter found"))?;

        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor::default(), None)
            .await
            .map_err(|e| JsValue::from_str(&format!("Device error: {e}")))?;

        let caps = surface.get_capabilities(&adapter);
        let format = caps.formats[0];
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width,
            height,
            present_mode: wgpu::PresentMode::Fifo,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);

        let initial = FrameUniforms {
            meta: [width as f32, height as f32, 0.0, 60.0],
            offsets: [0.0; 4],
            tone: [1.0, 1.0, 1.0, 0.0],
        };
        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("FBMSL Frame Uniforms"),
            contents: bytemuck::bytes_of(&initial),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("FBMSL BindGroupLayout"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });

        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("FBMSL BindGroup"),
            layout: &bind_group_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform_buf.as_entire_binding(),
            }],
        });

        let pipeline = build_pipeline(&device, &bind_group_layout, format, DEFAULT_WGSL);

        Ok(Self {
            device,
            queue,
            surface,
            config,
            pipeline,
            uniform_buf,
            bind_group,
            bind_group_layout,
        })
    }

    /// Replaces the active WGSL shader program compiled from FBMSL.
    pub fn set_wgsl(&mut self, wgsl_source: &str) {
        self.pipeline = build_pipeline(
            &self.device,
            &self.bind_group_layout,
            self.config.format,
            wgsl_source,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub fn render(
        &mut self,
        width: u32,
        height: u32,
        time: f32,
        fps: f32,
        x_offset: f32,
        y_offset: f32,
        time_offset: f32,
        frame_offset: f32,
        exposure: f32,
        gamma: f32,
        clamp_output: bool,
    ) -> Result<(), JsValue> {
        let w = width.max(1);
        let h = height.max(1);
        if self.config.width != w || self.config.height != h {
            self.config.width = w;
            self.config.height = h;
            self.surface.configure(&self.device, &self.config);
        }

        let uniforms = FrameUniforms {
            meta: [w as f32, h as f32, time, fps],
            offsets: [x_offset, y_offset, time_offset, frame_offset],
            tone: [exposure, gamma, if clamp_output { 1.0 } else { 0.0 }, 0.0],
        };
        self.queue
            .write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&uniforms));

        let frame = self
            .surface
            .get_current_texture()
            .map_err(|e| JsValue::from_str(&format!("Surface texture error: {e}")))?;
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("FBMSL Render Encoder"),
            });

        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("FBMSL Main Pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.bind_group, &[]);
            pass.draw(0..3, 0..1);
        }

        self.queue.submit(Some(encoder.finish()));
        frame.present();
        Ok(())
    }
}

fn build_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    format: wgpu::TextureFormat,
    wgsl_source: &str,
) -> wgpu::RenderPipeline {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("FBMSL WGSL Shader"),
        source: wgpu::ShaderSource::Wgsl(wgsl_source.into()),
    });
    let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("FBMSL Pipeline Layout"),
        bind_group_layouts: &[layout],
        push_constant_ranges: &[],
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("FBMSL Render Pipeline"),
        layout: Some(&pipeline_layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: "vs_main",
            buffers: &[],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: "fs_main",
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: wgpu::PipelineCompilationOptions::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview: None,
        cache: None,
    })
}
