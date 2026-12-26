# 参与 Fabrik 开发

这里写代码如何组织，以及往里加东西时要守的规则。词的含义见 [CONTEXT.md](CONTEXT.md)，为什么这样设计见 [docs/prd/](docs/prd/)，如何运行见 [README](README.md)。

如果某条规则让代码更难懂，在 pull request 里说出来并修改规则，不要悄悄绕过。

## 分层

采用领域驱动设计的分层架构：

| 层 | 放什么 | 可以用 | 不可以 |
|---|---|---|---|
| `src/domain/` | 领域概念与规则：实体、值对象、状态机、判定 | 只有自己 | 做 I/O、认识 GitHub 或 pi、读时钟 |
| `src/application/` | 编排用例：先后顺序、Slot 的占用与释放、落库时机、给执行体的 prompt | `domain`、`infra` | 自己决定一条领域规则，直接拼 `gh`/`git` 命令 |
| `src/infra/` | 外部机制：GitHub、git、pi、SQLite、文件布局、进程、日志 | `domain` 的类型 | 调用规则，认识 `application` |

`main.ts` 在最上面：解析命令行、加载配置、打开数据库，然后调用一个用例。

`src/layering.test.ts` 检查这些依赖方向。infra 只能 `import type` domain，唯一的例外是 `infra/persistence/works.ts`，它要从数据库重建 `Work` 实体。

每种机制只有一个实现，所以 application 直接调用 infra，不设 port/adapter 接口；出现第二个实现时再抽取。

### 该放哪里？

1. 所有外部调用都成功时，它仍可能是错的吗？那是规则：`domain/`。
2. 它执行命令、碰文件、或翻译外部格式吗？那是机制：`infra/`。
3. 它把上面两者排出先后，或在步骤之间持有状态吗？那是编排：`application/`。

一个函数同时占了几条，就拆开。例如"PR 是否被人接手"：`infra` 列出 commit 作者，`domain` 判断谁算接手，`application` 把两者接起来。

外部词汇在 `infra` 边界翻译成我们的词汇（`CHANGES_REQUESTED` → `changes_requested`），不认识的值如实翻译成 `other` 或 `unknown`，不猜。

## 模块

- **一个目录一个层次。** 调用者在被调用者之上，不与它并列：`own-pr/index.ts` 是每轮的顺序，`probe.ts`、`repair.ts`、`answer-feedback.ts` 是它的步骤。
- **不为嵌套而嵌套。** 按主题和变化的原因拆分，不按长度。
- **`index.ts` 讲这个模块是什么**：它的入口、步骤顺序、每个子文件一行说明。细节放进子文件。
- **只有一个调用者的辅助函数放在调用者旁边**，不 export。
- 多个用例共用的上下文是 `application/factory.ts` 的 `Factory`，不要逐个传 config、paths、仓储。

## 状态变更

- `Work` 的状态只经由 `application/transition.ts` 改变，它保证改完就落库。
- 占到的 Slot 必须恰好释放一次，写在 `finally` 里。
- 不要用 `as` 绕过 `State` 或 `ReleaseTo`：类型对不上，说明有一条迁移没有想清楚。

## 命名

- **用 `CONTEXT.md` 里的词**，不用它说要避免的词。新概念先在那里加一条。
- 用准确的词，避免 `Manager`、`Helper`、`Util`。
- 不重复路径，文件以主题命名；函数说它达成什么：`followOwnPrs`、`pickUpQueued`。

## 测试

- 规则在 `domain/` 用普通值测试，测试文件放在被测文件旁边：`next-step.test.ts`。
- 测试名是它证明的那句话：`"a done work goes nowhere"`。
- 提交前运行 `npm run check` 和 `npm test`。
