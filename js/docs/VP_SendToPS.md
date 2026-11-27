# Send to PS

将图像连接到 RGB/RGBA 即可。仅连接这一个口时，RGB 输入保存为 RGB PNG，RGBA 输入保存为 RGBA PNG 并保留每个像素的透明度。要从 PS Images 单线传输透明图，使用它的 RGBA 输出。

需要替换图像不透明度时，连接 ALPHA。外接 ALPHA 优先于内嵌透明通道，0 表示透明，1 表示不透明。ALPHA 宽高必须和图像一致。一张 ALPHA 可用于同一批次的所有图像。

节点继续输出固定三通道 RGB 和最终 ALPHA，方便下游使用。Vplugins 发起的运行保存结果并交回 Photoshop。独立 ComfyUI Queue 将结果写入临时预览目录。
