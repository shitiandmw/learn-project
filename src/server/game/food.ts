import type { Food, Point } from "../../shared/types.js";

let foodCounter = 0;

export function createFood(point: Point, kind: Food["kind"]): Food {
  foodCounter += 1;
  return {
    ...point,
    id: `${kind}-${Date.now().toString(36)}-${foodCounter}`,
    kind,
    value: 1
  };
}
