import type { AppModule } from "./types";
import todo from "./todo";
import studyPlan from "./study-plan";
import supplement from "./supplement";
import studyLog from "./study-log";
import miniTable from "./mini-table";
import bookshelf from "./bookshelf";
import schedule from "./schedule";
import notes from "./notes";
import projects from "./projects";
import backup from "./backup";

/** 所有已启用的模块。新增模块只需在这里注册一行。 */
// 注：打卡（habit-checkin）已并入 To Do List 页面右栏，不再单独注册；
// 想拆回独立模块时把它加回这个数组即可。
// 原来独立的「此刻」模块 2026-07 并进了时间轴（study-plan），现在是它的「当前」视图；
// 时间轴只剩「当前／本周」两个视图（「今天」「路线」已删，路线在日程页）。
export const modules: AppModule[] = [studyPlan, schedule, todo, supplement, studyLog, projects, miniTable, bookshelf, notes, backup];

export function getModule(id: string): AppModule | undefined {
  return modules.find((m) => m.manifest.id === id);
}
