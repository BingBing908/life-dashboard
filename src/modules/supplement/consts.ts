/** 饮食页的常量：补剂安排、三餐、经期提示、饮品品类和配色。 */
import { type DrinkSubtype, type MealKey } from "./data";

/** 基础代谢（Mifflin-St Jeor，按本人数据估算，往低估）；低于它有掉发风险 */
export const BMR = 1420;

/** 1=周一 … 7=周日；按 Rosie 作息表的补剂安排 */
export const SCHEDULE: Record<number, { morning: string[]; noon: string[]; evening: string[] }> = {
  1: { morning: ["维D"],           noon: ["鱼油", "辅酶Q10"], evening: ["小红镁"] },
  2: { morning: [],                noon: ["鱼油", "辅酶Q10"], evening: ["钙镁锌"] },
  3: { morning: ["复合维B", "维C"], noon: ["鱼油", "辅酶Q10"], evening: ["小红镁"] },
  4: { morning: [],                noon: ["鱼油", "辅酶Q10"], evening: ["钙镁锌"] },
  5: { morning: ["复合维B", "维C"], noon: ["鱼油", "辅酶Q10"], evening: ["小红镁"] },
  6: { morning: [],                noon: ["鱼油", "辅酶Q10"], evening: [] },
  7: { morning: ["复合维B", "维C"], noon: ["鱼油", "辅酶Q10"], evening: [] },
};

export const DAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export const MEALS: { key: MealKey; label: string; cook: string; takeout: string }[] = [
  {
    key: "早",
    label: "早餐",
    cook: "水煮蛋 2 个 + 无糖燕麦牛奶 + 一小把莓果 / 一个苹果",
    takeout: "便利店：茶叶蛋 + 无糖豆浆 + 水煮玉米",
  },
  {
    key: "午",
    label: "午餐",
    cook: "鸡胸 / 虾 + 糙米饭一拳 + 清炒时蔬两拳",
    takeout: "轻食沙拉（油醋汁减半）/ 清汤麻辣烫（多菜 + 鸡胸豆腐，免麻酱油碟）",
  },
  {
    key: "晚",
    label: "晚餐",
    cook: "清蒸鱼 / 豆腐 + 大量绿叶菜，主食减半或不吃",
    takeout: "关东煮（萝卜 / 海带 / 豆腐 / 蛋，少丸子）/ 白灼虾鸡 + 焯青菜",
  },
];

/** 经期饮食建议：经期开关打开时显示在三餐区顶部（水肿是水不是脂肪，别靠饿减） */
export const PERIOD_MEAL_TIPS: string[] = [
  "体重涨 1–2kg 是经期存水，不是长胖——结束后几天自己掉回来，别焦虑。",
  "热量守在基代 1420、别再少吃：水肿靠饿减不掉，只会掉肌肉和头发。",
  "少盐少酱：钠让身体存更多水，肿得更明显。",
  "多喝温水：喝够反而帮排水，别不敢喝。",
  "多蛋白 + 含钾食物（香蕉 / 菠菜 / 土豆）帮平衡水分。",
  "适量红肉 / 动物肝补铁（经期失血），配维C 吸收更好。",
  "这几天先别每天称重，等经期结束再看空腹体重趋势。",
];

export const SUBTYPES: DrinkSubtype[] = ["奶茶", "果茶", "酸奶"];

export const SUGARS = ["无糖", "三分糖", "五分糖", "七分糖", "全糖"];

export const DRINK_COLOR: Record<DrinkSubtype, { dot: string; chip: string }> = {
  奶茶: { dot: "bg-red-500", chip: "bg-red-50 text-red-700" },
  果茶: { dot: "bg-green-500", chip: "bg-green-50 text-green-700" },
  酸奶: { dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700" },
};

/**
 * 按品类取配色，**品类不在表里也不会崩**。
 *
 * `subtype` 在类型上只有三种，但那是库里读出来的字符串：老数据、别的设备上的新品类、
 * 手工写进云端的行都可能是表里没有的值。直接 `DRINK_COLOR[x].dot` 遇到这种行会取到 undefined、
 * 整页渲染崩掉。兜底用酸奶那一档——月历 `colorOf` 对「不是奶茶也不是果茶」的本来就是这个紫。
 */
export function drinkColor(subtype: string): { dot: string; chip: string } {
  const table: Record<string, { dot: string; chip: string } | undefined> = DRINK_COLOR;
  return table[subtype] ?? DRINK_COLOR.酸奶;
}
