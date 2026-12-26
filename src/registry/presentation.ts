import type { PublicIncident } from "./public";

const date = new Intl.DateTimeFormat("es-CL", {
	dateStyle: "long",
	timeZone: "UTC",
});

export function formatDate(iso: string) {
	return date.format(new Date(iso));
}

export const categoryLabels = {
	identity: "Datos de identificación",
	contact: "Datos de contacto",
	account: "Datos de cuenta",
	financial: "Datos financieros",
	health: "Datos de salud",
	biometric: "Datos biométricos",
	location: "Datos de ubicación",
	other: "Otros datos",
} satisfies Record<
	PublicIncident["dataCategories"][number]["category"],
	string
>;
