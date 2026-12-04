"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, ChevronDown, ChevronUp, Loader2, X } from "lucide-react";
import type { AdminInventoryRecord } from "@/lib/inventory/inventory-helpers";
import {
  convertMinStockInputUnit,
  evaluateMinStockInput,
  getPreferredMinStockDisplay,
} from "@/lib/inventory/stock-alerts";
import {
  getDefaultUnitTypeForCategory,
  toStorageQuantity,
} from "@/lib/inventory/units-and-money";
import { saveInventoryProduct } from "@/services/inventory.service";
import {
  FRAGRANCE_INTENSITIES,
  FRAGRANCE_INTENSITY_LABELS,
  FRAGRANCE_OCCASIONS,
  FRAGRANCE_OCCASION_LABELS,
  INVENTORY_CATEGORIES,
  INVENTORY_CATEGORY_LABELS,
  OLFACTORY_FAMILIES,
  OLFACTORY_FAMILY_LABELS,
  PRODUCT_GENDERS,
  PRODUCT_GENDER_LABELS,
  type FragranceIntensity,
  type FragranceOccasion,
  type InputUnit,
  type InventoryCategory,
  type OlfactoryFamily,
  type ProductGender,
} from "@/types/inventory";

interface InventoryFormModalProps {
  record: AdminInventoryRecord | null;
  actorUid: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const ENVASE_SUBCATEGORY_SUGGESTIONS = [
  "BOTELLAS",
  "SPLASH",
  "ESTUCHE",
  "TIRA OLFATIVA",
  "GRAFADORA",
] as const;

export function InventoryFormModal({
  record,
  actorUid,
  onClose,
  onSaved,
}: InventoryFormModalProps) {
  const isEditing = record !== null;
  const existingItem = record?.item ?? null;

  const [category, setCategory] = useState<InventoryCategory>(
    existingItem?.category ?? "ESENCIA",
  );
  const [ref, setRef] = useState(existingItem?.ref ?? "");
  const [nombreReal, setNombreReal] = useState(existingItem?.nombreReal ?? "");
  const [nombreIber, setNombreIber] = useState(existingItem?.nombreIber ?? "");
  const [subCategory, setSubCategory] = useState(
    existingItem?.subCategory ?? "",
  );
  const [brand, setBrand] = useState(existingItem?.brand ?? "");
  const [precio1Input, setPrecio1Input] = useState(
    record?.cost ? String(record.cost.precio1Usd) : "",
  );
  const [gender, setGender] = useState<ProductGender | "">(
    existingItem?.gender ?? "",
  );
  const [capacityMlInput, setCapacityMlInput] = useState(
    existingItem?.capacityMl ? String(existingItem.capacityMl) : "",
  );
  const initialMinDisplay = getPreferredMinStockDisplay(
    existingItem?.minStockBodega ?? 0,
    getDefaultUnitTypeForCategory(existingItem?.category ?? "ESENCIA"),
  );
  const [initialStockInput, setInitialStockInput] = useState("0");
  const [initialStockUnit, setInitialStockUnit] = useState<"g" | "kg">("kg");
  const [minStockInput, setMinStockInput] = useState(
    initialMinDisplay.inputValue,
  );
  const [minStockUnit, setMinStockUnit] = useState<"g" | "kg">(
    initialMinDisplay.inputUnit === "kg" ? "kg" : "g",
  );
  const [active, setActive] = useState(existingItem?.active ?? true);

  const hasInitialOlfactory = Boolean(
    existingItem?.olfactoryFamily ||
      existingItem?.aromaDescription ||
      existingItem?.topNotes ||
      existingItem?.heartNotes ||
      existingItem?.baseNotes ||
      existingItem?.intensity ||
      existingItem?.occasion,
  );
  const [olfactoryOpen, setOlfactoryOpen] = useState(hasInitialOlfactory);
  const [olfactoryFamily, setOlfactoryFamily] = useState<OlfactoryFamily | "">(
    existingItem?.olfactoryFamily ?? "",
  );
  const [intensity, setIntensity] = useState<FragranceIntensity | "">(
    existingItem?.intensity ?? "",
  );
  const [occasion, setOccasion] = useState<FragranceOccasion | "">(
    existingItem?.occasion ?? "",
  );
  const [aromaDescription, setAromaDescription] = useState(
    existingItem?.aromaDescription ?? "",
  );
  const [topNotes, setTopNotes] = useState(existingItem?.topNotes ?? "");
  const [heartNotes, setHeartNotes] = useState(existingItem?.heartNotes ?? "");
  const [baseNotes, setBaseNotes] = useState(existingItem?.baseNotes ?? "");

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const unitType = getDefaultUnitTypeForCategory(category);
  const supportsOlfactoryProfile = category !== "ENVASE";

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  function handleMinStockUnitSwitch(nextUnit: "g" | "kg") {
    if (unitType !== "GRAM" || minStockUnit === nextUnit) return;
    setMinStockInput((prev) =>
      convertMinStockInputUnit(prev, minStockUnit, nextUnit),
    );
    setMinStockUnit(nextUnit);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedPrice = Number(precio1Input.trim().replace(",", "."));
    if (
      precio1Input.trim().length === 0 ||
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0
    ) {
      setError("Ingresa un PRECIO 1 válido mayor o igual a 0.");
      return;
    }

    let capacityMl: number | null = null;
    if (capacityMlInput.trim().length > 0) {
      const cap = Number.parseInt(capacityMlInput.trim(), 10);
      if (!Number.isInteger(cap) || cap <= 0 || cap > 5000) {
        setError("La capacidad en ml debe ser un entero entre 1 y 5000.");
        return;
      }
      capacityMl = cap;
    }

    let stockBodega = existingItem?.stockBodega ?? 0;
    if (!isEditing) {
      const rawStock = Number(initialStockInput.trim().replace(",", ".") || "0");
      if (!Number.isFinite(rawStock) || rawStock < 0) {
        setError("El stock inicial debe ser un número mayor o igual a 0.");
        return;
      }
      const chosenUnit: InputUnit =
        unitType === "GRAM" ? initialStockUnit : "Und";
      try {
        stockBodega = toStorageQuantity(rawStock, chosenUnit, unitType);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Cantidad de stock inicial inválida.",
        );
        return;
      }
    }

    const chosenMinUnit: InputUnit = unitType === "GRAM" ? minStockUnit : "Und";
    const minStockEval = evaluateMinStockInput({
      rawValue: minStockInput,
      inputUnit: chosenMinUnit,
      unitType,
      allowEmptyAsZero: true,
    });
    if (!minStockEval.isValid || minStockEval.storageQty === null) {
      setError(
        minStockEval.error ??
          "El stock mínimo debe ser un número finito mayor o igual a 0.",
      );
      return;
    }
    const parsedMinStock = minStockEval.storageQty;

    setSaving(true);
    try {
      await saveInventoryProduct({
        existingItemId: existingItem?.id ?? null,
        precio1Usd: parsedPrice,
        actorUid,
        itemInput: {
          ref,
          nombreReal,
          nombreIber,
          brand: category === "ENVASE" ? "" : brand,
          category,
          subCategory:
            category === "ENVASE" && subCategory.trim().length > 0
              ? subCategory.trim().toUpperCase()
              : null,
          unitType,
          stockBodega,
          minStockBodega: parsedMinStock,
          gender: category === "ENVASE" ? null : gender || null,
          capacityMl: category === "ESENCIA" ? null : capacityMl,
          olfactoryFamily: supportsOlfactoryProfile
            ? olfactoryFamily || null
            : null,
          aromaDescription: supportsOlfactoryProfile ? aromaDescription : "",
          topNotes: supportsOlfactoryProfile ? topNotes : "",
          heartNotes: supportsOlfactoryProfile ? heartNotes : "",
          baseNotes: supportsOlfactoryProfile ? baseNotes : "",
          intensity: supportsOlfactoryProfile ? intensity || null : null,
          occasion: supportsOlfactoryProfile ? occasion || null : null,
          imageUrl: existingItem?.imageUrl ?? "",
          isPublished: existingItem?.isPublished ?? false,
          active,
        },
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No fue posible guardar el producto.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inventory-form-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="inventory-form-title"
            className="font-display text-xl font-semibold text-text-primary"
          >
            {isEditing ? "Editar producto" : "Nuevo producto"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Cerrar"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-muted hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-category"
                className="block text-sm font-medium text-text-primary"
              >
                Línea comercial
              </label>
              <select
                id="inv-category"
                value={category}
                disabled={saving || isEditing}
                onChange={(e) =>
                  setCategory(e.target.value as InventoryCategory)
                }
                className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none disabled:bg-surface-muted/60"
              >
                {INVENTORY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {INVENTORY_CATEGORY_LABELS[cat]} (
                    {cat === "ESENCIA" ? "g / kg" : "Und"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-ref"
                className="block text-sm font-medium text-text-primary"
              >
                Código REF
              </label>
              <input
                id="inv-ref"
                type="text"
                required
                disabled={saving}
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                placeholder={category === "ESENCIA" ? "2006666" : "LZ-698-100ML"}
                className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-nombre-real"
                className="block text-sm font-medium text-text-primary"
              >
                {category === "ENVASE" ? "Nombre comercial (opcional)" : "Nombre comercial"}
              </label>
              <input
                id="inv-nombre-real"
                type="text"
                required={category !== "ENVASE"}
                disabled={saving}
                value={nombreReal}
                onChange={(e) => setNombreReal(e.target.value)}
                placeholder={
                  category === "ESENCIA"
                    ? "Ej. 212 VIP MEN"
                    : category === "ENVASE"
                      ? "Opcional"
                      : "Ej. Khamrah Eau de Parfum"
                }
                className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="inv-nombre-iber"
                className="block text-sm font-medium text-text-primary"
              >
                {category === "ENVASE"
                  ? "Tipo / Nombre Iber"
                  : "Nombre Iber / Proveedor"}
              </label>
              <input
                id="inv-nombre-iber"
                type="text"
                required={category === "ENVASE"}
                disabled={saving}
                value={nombreIber}
                onChange={(e) => setNombreIber(e.target.value)}
                placeholder={category === "ENVASE" ? "BOTELLAS" : "Opcional"}
                className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="inv-precio1"
                className="block text-sm font-medium text-text-primary"
              >
                {unitType === "GRAM"
                  ? "PRECIO 1 (USD / kg)"
                  : "PRECIO 1 (USD / Und)"}
              </label>
              <input
                id="inv-precio1"
                type="number"
                step="0.0001"
                min="0"
                required
                disabled={saving}
                value={precio1Input}
                onChange={(e) => setPrecio1Input(e.target.value)}
                placeholder={unitType === "GRAM" ? "34.50" : "0.64"}
                className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
              />
            </div>

            {category === "ENVASE" ? (
              <div>
                <label
                  htmlFor="inv-subcat"
                  className="block text-sm font-medium text-text-primary"
                >
                  Subcategoría
                </label>
                <input
                  id="inv-subcat"
                  type="text"
                  list="envase-subcat-list"
                  disabled={saving}
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  placeholder="BOTELLAS"
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm uppercase text-text-primary focus:border-brand-primary focus:outline-none"
                />
                <datalist id="envase-subcat-list">
                  {ENVASE_SUBCATEGORY_SUGGESTIONS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="inv-brand"
                  className="block text-sm font-medium text-text-primary"
                >
                  Marca
                </label>
                <input
                  id="inv-brand"
                  type="text"
                  disabled={saving}
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Opcional"
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
              </div>
            )}

            {category === "ESENCIA" ? (
              <div>
                <label
                  htmlFor="inv-gender"
                  className="block text-sm font-medium text-text-primary"
                >
                  Género
                </label>
                <select
                  id="inv-gender"
                  value={gender}
                  disabled={saving}
                  onChange={(e) =>
                    setGender(e.target.value as ProductGender | "")
                  }
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                >
                  <option value="">Sin especificar</option>
                  {PRODUCT_GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {PRODUCT_GENDER_LABELS[g]}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="inv-capacity"
                  className="block text-sm font-medium text-text-primary"
                >
                  Capacidad (ml)
                </label>
                <input
                  id="inv-capacity"
                  type="number"
                  min="1"
                  max="5000"
                  step="1"
                  disabled={saving}
                  value={capacityMlInput}
                  onChange={(e) => setCapacityMlInput(e.target.value)}
                  placeholder="100"
                  className="tabular-nums mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
              </div>
            )}
          </div>

          {(category === "ORIGINAL" || category === "REPLICA") && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="inv-gender-frag"
                  className="block text-sm font-medium text-text-primary"
                >
                  Género
                </label>
                <select
                  id="inv-gender-frag"
                  value={gender}
                  disabled={saving}
                  onChange={(e) =>
                    setGender(e.target.value as ProductGender | "")
                  }
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                >
                  <option value="">Sin especificar</option>
                  {PRODUCT_GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {PRODUCT_GENDER_LABELS[g]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {!isEditing && (
              <div>
                <label
                  htmlFor="inv-initial-stock"
                  className="block text-sm font-medium text-text-primary"
                >
                  Stock inicial Bodega
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="inv-initial-stock"
                    type="number"
                    min="0"
                    step={
                      unitType === "GRAM" && initialStockUnit === "kg"
                        ? "0.001"
                        : "1"
                    }
                    disabled={saving}
                    value={initialStockInput}
                    onChange={(e) => setInitialStockInput(e.target.value)}
                    className="tabular-nums min-h-11 flex-1 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                  />
                  {unitType === "GRAM" ? (
                    <div className="inline-flex rounded-lg bg-surface-muted p-1">
                      <button
                        type="button"
                        onClick={() => setInitialStockUnit("g")}
                        className={`min-h-9 rounded-md px-3 text-xs font-medium ${
                          initialStockUnit === "g"
                            ? "bg-surface text-text-primary shadow-xs"
                            : "text-text-secondary"
                        }`}
                      >
                        g
                      </button>
                      <button
                        type="button"
                        onClick={() => setInitialStockUnit("kg")}
                        className={`min-h-9 rounded-md px-3 text-xs font-medium ${
                          initialStockUnit === "kg"
                            ? "bg-surface text-text-primary shadow-xs"
                            : "text-text-secondary"
                        }`}
                      >
                        kg
                      </button>
                    </div>
                  ) : (
                    <span className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface-muted px-3 text-xs font-medium text-text-secondary">
                      Und
                    </span>
                  )}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="inv-min-stock"
                className="block text-sm font-medium text-text-primary"
              >
                Stock mínimo Bodega
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="inv-min-stock"
                  type="text"
                  inputMode="decimal"
                  disabled={saving}
                  value={minStockInput}
                  onChange={(e) => setMinStockInput(e.target.value)}
                  placeholder="0"
                  className="tabular-nums min-h-11 flex-1 rounded-lg border border-border-subtle bg-surface px-3.5 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                />
                {unitType === "GRAM" ? (
                  <div
                    role="group"
                    aria-label="Unidad de stock mínimo"
                    className="inline-flex rounded-lg bg-surface-muted p-1"
                  >
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleMinStockUnitSwitch("g")}
                      className={`min-h-9 rounded-md px-3 text-xs font-medium ${
                        minStockUnit === "g"
                          ? "bg-surface text-text-primary shadow-xs"
                          : "text-text-secondary"
                      }`}
                    >
                      g
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleMinStockUnitSwitch("kg")}
                      className={`min-h-9 rounded-md px-3 text-xs font-medium ${
                        minStockUnit === "kg"
                          ? "bg-surface text-text-primary shadow-xs"
                          : "text-text-secondary"
                      }`}
                    >
                      kg
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface-muted px-3 text-xs font-medium text-text-secondary">
                    Und
                  </span>
                )}
              </div>
            </div>
          </div>

          {supportsOlfactoryProfile && (
            <div className="rounded-lg border border-border-subtle bg-canvas/70">
              <button
                type="button"
                onClick={() => setOlfactoryOpen((prev) => !prev)}
                className="flex min-h-11 w-full items-center justify-between px-4 text-sm font-medium text-text-primary"
              >
                <span>Perfil olfativo (opcional)</span>
                {olfactoryOpen ? (
                  <ChevronUp className="h-4 w-4 text-text-secondary" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-text-secondary" />
                )}
              </button>

              {olfactoryOpen && (
                <div className="space-y-4 border-t border-border-subtle p-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="inv-family"
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Familia olfativa
                      </label>
                      <select
                        id="inv-family"
                        value={olfactoryFamily}
                        disabled={saving}
                        onChange={(e) =>
                          setOlfactoryFamily(
                            e.target.value as OlfactoryFamily | "",
                          )
                        }
                        className="mt-1 min-h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                      >
                        <option value="">Sin especificar</option>
                        {OLFACTORY_FAMILIES.map((family) => (
                          <option key={family} value={family}>
                            {OLFACTORY_FAMILY_LABELS[family]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="inv-intensity"
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Intensidad
                      </label>
                      <select
                        id="inv-intensity"
                        value={intensity}
                        disabled={saving}
                        onChange={(e) =>
                          setIntensity(
                            e.target.value as FragranceIntensity | "",
                          )
                        }
                        className="mt-1 min-h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                      >
                        <option value="">Sin especificar</option>
                        {FRAGRANCE_INTENSITIES.map((item) => (
                          <option key={item} value={item}>
                            {FRAGRANCE_INTENSITY_LABELS[item]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="inv-occasion"
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Ocasión
                      </label>
                      <select
                        id="inv-occasion"
                        value={occasion}
                        disabled={saving}
                        onChange={(e) =>
                          setOccasion(e.target.value as FragranceOccasion | "")
                        }
                        className="mt-1 min-h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                      >
                        <option value="">Sin especificar</option>
                        {FRAGRANCE_OCCASIONS.map((item) => (
                          <option key={item} value={item}>
                            {FRAGRANCE_OCCASION_LABELS[item]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="inv-aroma-desc"
                      className="block text-xs font-medium text-text-secondary"
                    >
                      Descripción del aroma
                    </label>
                    <textarea
                      id="inv-aroma-desc"
                      rows={2}
                      disabled={saving}
                      value={aromaDescription}
                      onChange={(e) => setAromaDescription(e.target.value)}
                      placeholder="1 a 2 líneas editoriales del perfil olfativo"
                      className="mt-1 w-full rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="inv-top-notes"
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Notas de salida
                      </label>
                      <input
                        id="inv-top-notes"
                        type="text"
                        disabled={saving}
                        value={topNotes}
                        onChange={(e) => setTopNotes(e.target.value)}
                        placeholder="Bergamota, canela"
                        className="mt-1 min-h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inv-heart-notes"
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Notas de corazón
                      </label>
                      <input
                        id="inv-heart-notes"
                        type="text"
                        disabled={saving}
                        value={heartNotes}
                        onChange={(e) => setHeartNotes(e.target.value)}
                        placeholder="Lavanda, praliné"
                        className="mt-1 min-h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inv-base-notes"
                        className="block text-xs font-medium text-text-secondary"
                      >
                        Notas de fondo
                      </label>
                      <input
                        id="inv-base-notes"
                        type="text"
                        disabled={saving}
                        value={baseNotes}
                        onChange={(e) => setBaseNotes(e.target.value)}
                        placeholder="Vainilla, madera de ámbar"
                        className="mt-1 min-h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-text-primary focus:border-brand-primary focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-text-primary">
            <input
              type="checkbox"
              checked={active}
              disabled={saving}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4 rounded border-border-subtle accent-brand-primary"
            />
            <span>Producto activo</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="min-h-11 rounded-lg border border-border-subtle bg-surface px-4 text-sm font-medium text-text-primary hover:bg-surface-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-white hover:bg-brand-primary-hover disabled:opacity-60"
            >
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {isEditing ? "Guardar cambios" : "Crear producto"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
