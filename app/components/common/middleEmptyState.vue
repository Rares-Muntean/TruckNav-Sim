<script lang="ts" setup>
withDefaults(
    defineProps<{
        iconSize?: number;
        title: string;
        description: string;
    }>(),
    {
        iconSize: 50,
    },
);
</script>

<template>
    <div class="middle-wrapper">
        <div class="middle-icon-wrapper">
            <slot name="icon">
                <Icon
                    name="lucide:compass"
                    :size="iconSize"
                    class="middle-icon"
                />
            </slot>
        </div>

        <div class="bottom-text">
            <div class="header-wrapper">
                <span class="header">{{ title }}</span>

                <slot name="info-box"> </slot>
            </div>

            <span class="sub-header"> {{ description }}. </span>
        </div>
    </div>
</template>

<style></style>
