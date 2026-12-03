export const PROJECT_CONTACT_ROLES = {
  ARCHITECT: "architect",
  PROJECT_MANAGER: "project_manager",
  CONSULTANT: "consultant",
} as const;

export type ProjectContactRoleType =
  (typeof PROJECT_CONTACT_ROLES)[keyof typeof PROJECT_CONTACT_ROLES];

export const PROJECT_CONTACT_ROLE_LABELS = {
  architect: "אדריכל",
  project_manager: "מנהל תיק",
  consultant: "יועץ",
} as const;

export const PROJECT_CONTACT_ROLE_COPY = {
  EMPTY: "לא שויך איש קשר",
  SECTION: "אנשי קשר בתיק או בדירה",
  CREATE_SECTION: "אנשי קשר בתיק",
  SHARED_EDIT: "שינוי הפרטים יעודכן גם בתיקים אחרים המשתמשים באיש הקשר",
} as const;
