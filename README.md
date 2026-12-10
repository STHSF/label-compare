# 机评对照

金融问答助手的机评结果左右对照页。左侧是版本一，右侧是版本二，按序号对齐。回答按 Markdown 显示，参考记录默认收起。

## 本地运行

```bash
npm install
npm run dev
```

浏览器打开 [http://127.0.0.1:47291/label-compare/](http://127.0.0.1:47291/label-compare/)。标题旁可以切到提示词测试：[http://127.0.0.1:47291/label-compare/prompt/](http://127.0.0.1:47291/label-compare/prompt/)。

静态包发布在 GitHub Pages 的 `/label-compare` 路径（<https://sthsf.github.io/label-compare/>），提示词测试在 <https://sthsf.github.io/label-compare/prompt/>，不是网站根目录：

```bash
npm run build
```

构建结果在 `out/`，其中已包含 `data/prod.csv` 与 `data/test.csv`。页面里的脚本、样式和预置 CSV 地址都带 `/label-compare` 前缀。本地预览时把 `out/` 目录放到站点的 `/label-compare/` 下。

## 数据

打开页面时会读取：

- `public/data/prod.csv`：版本一
- `public/data/test.csv`：版本二

也可以在页面上分别更换版本一或版本二，支持 CSV、XLSX、XLS。换完后按序号重新对齐。表头需要包含：序号、question、answer、refer、合规结论、合规原因、业务结论、业务原因、业务评分。末尾的「统计汇总」和 METADATA 不进入逐条列表，可在「汇总」里查看。

## 提示词测试

`/prompt/` 用系统提示词和用户提示词调用 OpenAI 兼容的 Chat Completions。默认地址是 `http://10.184.131.15/youfu/ds_v41_flash_test/v1/chat/completions`，模型 `ds41-flash`，`enable_thinking` 为 true，`temperature` 为 0.01，`stream` 默认是字符串 `"False"`，`chat_template_kwargs` 默认 `{ "thinking": false, "reasoning_effort": "high" }`。请求头里的 `biz` 默认是 `{"agent":"batch_run","plat":"postman","type":""}`。`Authorization` 默认为空，填在「模型配置」里，只保存在这台浏览器。地址是完整的 Chat Completions URL。请求头和超参写在同一份 JSON 里：`headers` 是请求头，其余键是请求体。`messages` 由系统提示词和用户提示词生成，不会用 JSON 里的 `messages`。抽屉底部的「测试」用这份地址、JSON 和上面的 messages 样例发送，结果只显示在按钮旁，不改页面上的提示词和调用结果。测试进行中可以点「停止」中止这次请求。请求头和超参数下面有一块只读的 messages 样例，是系统提示词加用户提示词。模型调用旁边的「模型版本」切换已保存的接口配置；默认版本是 `ds41-flash`。在「模型配置」里可以新增、改名和删除，正在编辑的就是当前选中的版本，批量调用也使用它。导入 JSONL，每行一条。多行时左侧按 `trace_id` 列出，下面小字是用户问（`question`）；点一条，右侧只显示这一条的规划和总结。一行里的 `plan` 显示在规划，`summary` 显示在总结。系统提示词读 `system_program`，没有则读 `system_prompt`。每一轮是 `turn1`、`turn2`…，用户提示词读 `user_program`，没有则读 `user_prompt`。规划按 `turn1`、`turn2`… 展示，模型调用只发送该段 `plan` 的系统提示词和当前轮用户提示词。总结不按轮次拆：`summary.system_program`（或 `system_prompt`）是系统提示词，`summary.user_program`（或 `user_prompt`）是用户提示词，`summary.output` 是原始 output。总结的模型调用只发送这两段。行上的 `trace_id`（也接受 `traceid`）、`question`、`time` 会显示在标题旁。每一轮左右两列：左边是导入的原始思考过程和 output（只读，字段依次尝试 thinking / 思考过程 / reasoning / reasoning_content，以及 output / content / answer / 回答），右边是本次模型调用的结果。「下载模板」带有示例原文，不含 Authorization。

静态页面由浏览器直接请求接口，接口需要允许跨域。`npm run dev` 会临时挂上 `/api/proxy`，可在配置里勾选「通过本地代理调用」；`npm run build` 会去掉这个路由，GitHub Pages 仍然是纯静态导出。

## 检查

```bash
npm test
```
