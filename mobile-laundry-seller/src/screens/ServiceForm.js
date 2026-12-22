import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Line } from '../components/Card';
import { H2 } from '../components/Txt';
import { Field, FieldError, Input } from '../components/Field';
import { Select } from '../components/Select';
import { Message } from '../components/Message';
import { Button } from '../components/Buttons';

/**
 * Add or edit a seller service: only category, subcategory, item name and price.
 * Sellers cannot create categories or subcategories.
 */
export default function ServiceForm({ editing = null, request, onSaved, onCancel }) {
  const isEditing = Boolean(editing);
  const [catState, setCatState] = useState({ loading: true, items: [], error: '' });
  const [subState, setSubState] = useState(() => ({
    forCategoryId: editing?.categoryId ?? '',
    loading: Boolean(editing?.categoryId),
    items: [],
    error: '',
  }));

  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  const [subcategoryId, setSubcategoryId] = useState(editing?.subcategoryId ?? '');
  const [itemName, setItemName] = useState(editing?.itemName ?? '');
  const [price, setPrice] = useState(editing ? String(editing.price) : '');

  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [saving, setSaving] = useState(false);

  // Active categories from the backend.
  useEffect(() => {
    let cancelled = false;
    request('/categories')
      .then((res) => {
        if (!cancelled) setCatState({ loading: false, items: res?.categories ?? [], error: '' });
      })
      .catch((err) => {
        if (!cancelled) setCatState({ loading: false, items: [], error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  // Active subcategories of the chosen category.
  useEffect(() => {
    if (!categoryId) return undefined;
    let cancelled = false;
    request(`/subcategories/${categoryId}`)
      .then((res) => {
        if (!cancelled) {
          setSubState({ forCategoryId: categoryId, loading: false, items: res?.subcategories ?? [], error: '' });
        }
      })
      .catch((err) => {
        if (!cancelled) setSubState({ forCategoryId: categoryId, loading: false, items: [], error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [categoryId, request]);

  const categories = catState.items;
  const loadingCategories = catState.loading;
  const categoriesError = catState.error;

  const subcategories = categoryId && subState.forCategoryId === categoryId ? subState.items : [];
  const loadingSubcategories = Boolean(categoryId) && (subState.loading || subState.forCategoryId !== categoryId);
  const subcategoriesError = categoryId && subState.forCategoryId === categoryId ? subState.error : '';

  // Dropdown options, keeping a deactivated historical mapping visible (read-only) while editing.
  const categoryOptions = {};
  const disabledCategories = [];
  const editingCategoryIsInactive =
    isEditing && editing.categoryId && !loadingCategories && !categories.some((c) => c.id === editing.categoryId);

  if (editingCategoryIsInactive) {
    categoryOptions[editing.categoryId] = `${editing.categoryName || 'Previous Category'} (Inactive)`;
    disabledCategories.push(editing.categoryId);
  } else if (isEditing && editing.categoryId && loadingCategories && !categoryOptions[editing.categoryId]) {
    categoryOptions[editing.categoryId] = editing.categoryName || 'Current Category';
  }
  for (const cat of categories) categoryOptions[cat.id] = cat.name;

  const subcategoryOptions = {};
  const disabledSubcategories = [];
  const editingSubcategoryIsInactive =
    isEditing &&
    editing.subcategoryId &&
    categoryId === editing.categoryId &&
    !loadingSubcategories &&
    !subcategories.some((s) => s.id === editing.subcategoryId);

  if (editingSubcategoryIsInactive) {
    subcategoryOptions[editing.subcategoryId] = `${editing.subcategoryName || 'Previous Subcategory'} (Inactive)`;
    disabledSubcategories.push(editing.subcategoryId);
  } else if (
    isEditing &&
    editing.subcategoryId &&
    categoryId === editing.categoryId &&
    loadingSubcategories &&
    !subcategoryOptions[editing.subcategoryId]
  ) {
    subcategoryOptions[editing.subcategoryId] = editing.subcategoryName || 'Current Subcategory';
  }
  for (const sub of subcategories) subcategoryOptions[sub.id] = sub.name;

  const handleCategoryChange = (nextCategoryId) => {
    setCategoryId(nextCategoryId);
    // A new category always clears the subcategory.
    setSubcategoryId('');
    setSubState({ forCategoryId: nextCategoryId, loading: Boolean(nextCategoryId), items: [], error: '' });
    setErrors((e) => ({ ...e, categoryId: '', subcategoryId: '' }));
    setSubmitError('');
  };

  const validate = () => {
    const next = {};
    const trimmedName = itemName.trim();
    const numPrice = Number(price);
    if (!categoryId) next.categoryId = 'Select a category';
    if (!subcategoryId) next.subcategoryId = 'Select a subcategory';
    if (trimmedName.length < 2 || trimmedName.length > 80) next.itemName = 'Item name must be between 2 and 80 characters';
    if (!String(price).trim() || !Number.isFinite(numPrice) || numPrice <= 0 || numPrice > 100000) {
      next.price = 'Enter a valid price greater than ₹0';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (saving) return;
    setSubmitError('');
    if (!validate()) return;
    setSaving(true);
    const payload = { categoryId, subcategoryId, itemName: itemName.trim(), price: Number(price) };
    try {
      const response = isEditing
        ? await request(`/services/${editing.id}`, { method: 'PUT', body: payload })
        : await request('/services', { method: 'POST', body: payload });
      onSaved(response, isEditing ? 'Service updated successfully' : 'Service added successfully');
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const historicalDeactivatedNotice = editingCategoryIsInactive || editingSubcategoryIsInactive;

  return (
    <Card>
      <Line>
        <H2>{isEditing ? `Edit ${editing.itemName}` : 'Add Service'}</H2>
      </Line>

      {historicalDeactivatedNotice && (
        <Message kind="note">
          {`The existing ${editingCategoryIsInactive ? 'category' : 'subcategory'} has been deactivated by admin. Your historical mapping stays preserved if you only update Item Name or Price, or you can switch to an active category and subcategory.`}
        </Message>
      )}

      {categoriesError ? <Message kind="alert">{categoriesError}</Message> : null}

      <Field label="Category">
        <Select
          label="Category"
          placeholder={
            categories.length === 0 && !loadingCategories && !editingCategoryIsInactive
              ? 'No active categories available'
              : 'Select category'
          }
          loading={loadingCategories}
          emptyText="No active categories configured by admin yet."
          options={categoryOptions}
          disabledValues={disabledCategories}
          value={categoryId}
          onChange={handleCategoryChange}
        />
        {errors.categoryId ? <FieldError>{errors.categoryId}</FieldError> : null}
      </Field>

      <Field label="Subcategory">
        <Select
          label="Subcategory"
          disabled={!categoryId}
          loading={loadingSubcategories}
          placeholder={!categoryId ? 'Select a category first' : 'Select subcategory'}
          emptyText="No active subcategories found for this category."
          options={subcategoryOptions}
          disabledValues={disabledSubcategories}
          value={subcategoryId}
          onChange={(nextSub) => {
            setSubcategoryId(nextSub);
            setErrors((e) => ({ ...e, subcategoryId: '' }));
            setSubmitError('');
          }}
        />
        {subcategoriesError ? <FieldError>{subcategoriesError}</FieldError> : null}
        {errors.subcategoryId ? <FieldError>{errors.subcategoryId}</FieldError> : null}
      </Field>

      <Field label="Item Name" error={errors.itemName}>
        <Input
          maxLength={80}
          placeholder="e.g. Men's Shirt"
          value={itemName}
          onChangeText={(value) => {
            setItemName(value);
            if (errors.itemName) setErrors((err) => ({ ...err, itemName: '' }));
          }}
        />
      </Field>

      <Field label="Price (₹)" error={errors.price}>
        <Input
          keyboardType="decimal-pad"
          placeholder="e.g. 40"
          value={price}
          onChangeText={(value) => {
            setPrice(value);
            if (errors.price) setErrors((err) => ({ ...err, price: '' }));
          }}
        />
      </Field>

      {submitError ? <Message kind="alert">{submitError}</Message> : null}

      <View style={styles.row}>
        <Button variant="ghost" inCard label="Cancel" disabled={saving} onPress={onCancel} style={styles.flex} />
        <Button
          inCard
          label={saving ? 'Saving…' : isEditing ? 'Save Changes' : 'Add Service'}
          disabled={saving || loadingCategories || loadingSubcategories}
          onPress={submit}
          style={styles.flex}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
});
