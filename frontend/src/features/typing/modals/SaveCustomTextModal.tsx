import { createForm } from "@tanstack/solid-form";
import { Accessor, JSXElement } from "solid-js";
import { z } from "zod";

import { AnimatedModal } from "#shared/components/common/animated-modal/AnimatedModal.tsx";
import { Checkbox } from "#shared/components/ui/form/Checkbox.tsx";
import { InputField } from "#shared/components/ui/form/InputField.tsx";
import { SubmitButton } from "#shared/components/ui/form/SubmitButton.tsx";
import { fromSchema } from "#shared/components/ui/form/utils.ts";
import { setCustomTextIndicator } from "#shared/states/core.ts";
import { hideModal } from "#shared/states/modals.ts";
import {
  showNoticeNotification,
  showErrorNotification,
  showSuccessNotification,
} from "#shared/states/notifications.ts";

import * as CustomText from "../runtime/content/custom-text";

const nameSchema = z
  .string()
  .min(1, "Name is required")
  .max(32, "Name must be 32 characters or less")
  .regex(
    /^[\w\s-]+$/,
    "Name can only contain letters, numbers, spaces, underscores and hyphens",
  );

export function SaveCustomTextModal(props: {
  textToSave: Accessor<string[]>;
}): JSXElement {
  const form = createForm(() => ({
    defaultValues: {
      name: "",
      isLong: false,
    },
    onSubmit: ({ value }) => {
      const text = props.textToSave();
      if (text.length === 0) {
        showNoticeNotification("Custom text can't be empty");
        return;
      }

      const saved = CustomText.setCustomText(value.name, text, value.isLong);
      if (saved) {
        setCustomTextIndicator(value);
        showSuccessNotification("Custom text saved");
        hideModal("SaveCustomText");
      } else {
        showErrorNotification("Error saving custom text");
      }
    },
  }));

  return (
    <AnimatedModal
      id="SaveCustomText"
      title="Save custom text"
      modalClass="max-w-sm"
      focusFirstInput={true}
      beforeShow={() => {
        form.reset();
      }}
    >
      <form
        class="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field
          name="name"
          validators={{
            onChange: ({ value }) => {
              const schemaErrors = fromSchema(nameSchema)({ value });
              if (schemaErrors !== undefined) {
                return schemaErrors;
              }

              const isLong = form.getFieldValue("isLong");
              if (CustomText.getCustomTextNames(isLong).includes(value)) {
                return "Duplicate name";
              }

              return undefined;
            },
          }}
          children={(field) => <InputField field={field} placeholder="name" />}
        />
        <form.Field
          name="isLong"
          listeners={{
            onChange: () => {
              void form.validateField("name", "change");
            },
          }}
          children={(field) => (
            <Checkbox field={field} label="Long text (book mode)" />
          )}
        />
        <div class="text-xs text-sub">
          Disables editing this text but allows you to save progress by{" "}
          <span class="pointer-coarse:hidden">
            pressing shift + enter or bailing out.
          </span>
          <span class="hidden pointer-coarse:inline">
            tapping save progress under the words.
          </span>{" "}
          You can then load this text again to continue where you left off.
        </div>
        <SubmitButton form={form} variant="button" text="save" />
      </form>
    </AnimatedModal>
  );
}
