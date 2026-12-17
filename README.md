# Browser Dock

淘宝直播中控台自动化工具（pnpm monorepo）

## 结构

```
apps/
  desktop/    # Electron 桌面端（electron-vite + React）
  server/     # NestJS 服务端（规划中，见其 README）
packages/
  shared/     # 跨端共享类型包（规划中，见其 README）
```

## 开发

要求 Node.js >= 22.12 与 pnpm >= 9。

```bash
pnpm install
pnpm dev          # 桌面端开发（等价 pnpm -C apps/desktop dev）
```

桌面端开发服务固定使用 `http://localhost:7310`，端口被占用时会报错。

根目录脚本均为对 `apps/desktop` 的代理：`build`、`build:mac`、`build:win`、`typecheck`、`lint`、`test:*`。
也可以直接进入 `apps/desktop` 执行同样的脚本。

## 实时监看

应用底部常驻「实时监看」栏：有任务执行时以缩略图并排显示各账号当前页面，随任务状态实时刷新，切换页面不会中断；点击缩略图打开该任务的置顶小窗，右侧按钮打开全部任务的置顶总览，也可以在手动运行任务前先打开。「执行监控」的「实时画面」与任务行按钮可在页面内 / 置顶窗查看只读大图。画面仅供观察，关闭预览后任务继续执行。

只看页面时，进入「账号管理」，在对应账号行点击「打开中控台」，粘贴链接或填入直播场次 ID。置顶小窗沿用该账号的会话，打开页面时无需创建或执行任务。

## 打包

```bash
pnpm build           # 仅打包到 apps/desktop/out/
pnpm build:mac       # 生成 dmg + zip
```

Windows 安装包（nsis）通过 GitHub Actions 在 Windows 环境原生构建：
`.github/workflows/build-windows.yml`（手动触发或推送 `v*` tag），
产物为 x64 exe 安装包。

未配置 Apple 开发者签名，首次打开需右键 → 打开；Windows 首启 SmartScreen 提示属预期。

## 文档

- [架构设计](apps/desktop/docs/project-architecture-design.md)
