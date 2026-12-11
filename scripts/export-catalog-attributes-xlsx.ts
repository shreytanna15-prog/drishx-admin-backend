/**
 * One-off: dump catalog attribute masters into a single Excel sheet.
 * Columns = attribute kinds; rows = values (independent per column).
 *
 * Run: npx tsx scripts/export-catalog-attributes-xlsx.ts
 * Out:  tmp/catalog-attributes.xlsx
 */
import "dotenv/config";
import { mkdirSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { prisma } from "../app/lib/prisma";

function cell(name: string, code: string, isActive: boolean) {
  const base = code ? `${name} (${code})` : name;
  return isActive ? base : `${base} [inactive]`;
}

function fmtPower(n: { toString(): string }) {
  return Number(n).toFixed(2);
}

async function main() {
  const orderBy = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  const select = { name: true, code: true, isActive: true };

  const [
    families,
    bases,
    materials,
    indexes,
    coatings,
    colors,
    diameters,
    progressiveTypes,
    additions,
    axes,
    powerRanges,
  ] = await Promise.all([
    prisma.lensFamily.findMany({ orderBy, select }),
    prisma.lensBase.findMany({ orderBy, select }),
    prisma.lensMaterial.findMany({ orderBy, select }),
    prisma.lensIndex.findMany({ orderBy, select }),
    prisma.lensCoating.findMany({ orderBy, select }),
    prisma.lensColor.findMany({ orderBy, select }),
    prisma.lensDiameter.findMany({ orderBy, select }),
    prisma.lensProgressiveType.findMany({ orderBy, select }),
    prisma.lensAddition.findMany({ orderBy, select }),
    prisma.lensAxis.findMany({ orderBy, select }),
    prisma.lensPowerRange.findMany({
      orderBy: [
        { sortOrder: "asc" },
        { sphMin: "asc" },
        { sphMax: "asc" },
        { cylMin: "asc" },
        { cylMax: "asc" },
      ],
      select: {
        sphMin: true,
        sphMax: true,
        cylMin: true,
        cylMax: true,
        isActive: true,
      },
    }),
  ]);

  const columns: Array<{ header: string; values: string[] }> = [
    {
      header: "Family",
      values: families.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Base",
      values: bases.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Material",
      values: materials.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Index",
      values: indexes.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Coating",
      values: coatings.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Color",
      values: colors.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Diameter",
      values: diameters.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Progressive type",
      values: progressiveTypes.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Addition",
      values: additions.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Axis",
      values: axes.map((r) => cell(r.name, r.code, r.isActive)),
    },
    {
      header: "Power range",
      values: powerRanges.map((r) => {
        const label = `SPH ${fmtPower(r.sphMin)}/${fmtPower(r.sphMax)} · CYL ${fmtPower(r.cylMin)}/${fmtPower(r.cylMax)}`;
        return r.isActive ? label : `${label} [inactive]`;
      }),
    },
  ];

  const wb = new ExcelJS.Workbook();
  wb.creator = "DrishX one-off export";
  const sheet = wb.addWorksheet("Catalog attributes");
  sheet.addRow(columns.map((c) => c.header));
  sheet.getRow(1).font = { bold: true };

  const maxRows = Math.max(0, ...columns.map((c) => c.values.length));
  for (let i = 0; i < maxRows; i += 1) {
    sheet.addRow(columns.map((c) => c.values[i] ?? ""));
  }

  for (let col = 1; col <= columns.length; col += 1) {
    sheet.getColumn(col).width = 28;
  }

  const outDir = path.join(process.cwd(), "tmp");
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "catalog-attributes.xlsx");
  await wb.xlsx.writeFile(outPath);

  console.log(`Wrote ${outPath}`);
  for (const c of columns) {
    console.log(`  ${c.header}: ${c.values.length}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
