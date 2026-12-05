export const ROUTES = {
  BOARD: "/",
  AIRFLOW: "/airflow",
  TASKS: "/tasks",
  LOGIN: "/login",
  COMPONENTS: "/components",
  QUOTATIONS: "/quotations",
  PROJECTS: "/projects",
  SETTINGS: "/settings",
  NEW_TASK: "/tasks/new",
  EMPLOYEES: "/employees",
  CUSTOMERS: "/customers",
  NEW_PROJECT: "/projects/new",
  NEW_CUSTOMER: "/customers/new",
} as const;

export const ROUTE_SEGMENTS = {
  NEW: "new",
  EDIT: "edit",
  APARTMENTS: "apartments",
} as const;

export const UUID_PATTERN = "[0-9a-f-]{36}";
