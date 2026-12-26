import * as z from "zod";
import { stepSchema } from "../tasks/steps.js";

export const stepListSchema = z.array(stepSchema).min(1).max(100);
