# LightColor 音乐舞台灯光预测

面向舞台灯光编排灯光师。用音乐结构、情绪和重鼓点生成灯光草案，在正面观众视角检查换色和闪烁，再微调并导出灯光时间表。

- [打开网页演示](https://lanwenxuan4528.github.io/lightcolor/) · GitHub Pages 启用后，点击「载入示例」，随后播放音频。可拖动时间轴、切换配色、调色或移动换色点。
- [下载 Windows 64 位离线版](https://github.com/lanwenxuan4528/LightColor/releases/tag/v1.0.0) · Release 发布后，解压完整目录并双击 `Start.cmd`。包内含 Python 运行时和所需模型。

## 产品案例

LightColor 面向舞台灯光编排灯光师。案例介绍了从载入音频、预览和微调灯光到导出复演的流程，以及背后的模型和灯光规则。

[查看产品案例（PDF）](./docs/lightcolor-product-case.pdf)

## 新歌曲分析

在线演示重放示例曲的预计算结果。上传任意歌曲并识别新段落需要运行本地 Python 模型后台。请下载离线版，导入 MP3、WAV 或 FLAC。分析后也可上传 LRC 或 TXT，让歌词参与效价评分。复演时可先加载导出的时间表，再打开对应的音频。

## 技术与目录

- `backend/app` · FastAPI 服务，HTDemucs 分轨，All-In-One-Infer 与 Harmonix 八折模型识别结构，鼓轨强瞬态检测。
- `docs` · GitHub Pages 发布目录。Three.js 舞台模拟，Essentia MusiCNN 与 DEAM 情绪回归，段落情绪分类，歌词词典规则与灯光时间轴。
- `Start.cmd` · Windows 离线包启动脚本，使用包内运行时。仓库源码依赖独立的运行时和权重，完整运行请用 Release 附件。
