# PS Images（五口兼容版本）

旧 API 工作流的 `VP_Image` 依次输出固定三通道 RGB、ALPHA、选区 MASK、width 和 height。ALPHA 的 1 表示不透明，0 表示透明。旧 API 工作流需要保留透明度时，把 RGB 和 ALPHA 一起接到 Send to PS。

在编辑器中打开标准五口工作流会自动换成六口 PS Images。原有连线保持其原始含义。需要单线传透明图时，选用新节点的 RGBA 输出。桥接预览显示最近一次任务使用的图像，下一次运行时更新。
